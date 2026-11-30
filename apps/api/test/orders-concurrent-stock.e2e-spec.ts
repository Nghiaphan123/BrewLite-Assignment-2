import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createE2EApp } from './setup/e2e-app.js';
import { productStock, seedProduct, seedUser, seedOrder } from './setup/fixtures.js';
import { loginAs } from './setup/auth.js';
import { PrismaService } from '../src/common/prisma.service.js';

/**
 * Graded test (c) from assignment PDF §9:
 * "đặt đồng thời không vượt quá tồn kho"
 * Scenario: scenarios.md S-ORD-6.
 *
 * Two parallel payments for the last unit: exactly one succeeds, the other is
 * rejected with 409 OUT_OF_STOCK, and the stock ends at 0. A drink has no stock of
 * its own: it is made from ingredients, so "the last unit" is the last portion
 * of an ingredient, and two different drinks sharing it race for it too.
 *
 * IMPORTANT: this test must NOT wrap the two requests in a single transaction.
 * It uses Promise.all on two independent HTTP requests with two different users
 * and two different Idempotency-Keys. That is what makes the race real.
 */
describe('Concurrent stock (graded test c)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokenA: string;
  let tokenB: string;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createE2EApp());
    const userA = await seedUser(prisma, 'race-a@example.com');
    const userB = await seedUser(prisma, 'race-b@example.com');
    userAId = userA.id;
    userBId = userB.id;
    tokenA = await loginAs(app, userA.email);
    tokenB = await loginAs(app, userB.email);
  });

  afterAll(async () => {
    await app.close();
  });

  /**
  * Graded test (c), case 1 — assignment PDF §9:
  * "đặt đồng thời không vượt quá tồn kho".
  *
  * Two parallel payments for the last unit. Exactly one must succeed (PAID),
  * the other must be rejected with 409 OUT_OF_STOCK. Final stock must be 0
  * (exactly one successful decrement).
  *
  * The two requests use different users and different idempotency keys, so
  * this is a genuine race for stock, not an idempotency replay. The
  * conditional UPDATE (where: { id, stock: { gte: needed } }) is what
  * serializes them: Postgres locks the ingredient row, and the second UPDATE
  * re-reads the stock and matches nothing.
  */
  it('two parallel payments for stock 1: one PAID, one 409 OUT_OF_STOCK, stock 0', async () => {
    const product = await seedProduct(prisma, { stock: 1, price: 35000 });
    const orderA = await seedOrder(prisma, userAId, product.id, { qty: 1 });
    const orderB = await seedOrder(prisma, userBId, product.id, { qty: 1 });

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokenA}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderId: orderA.id, method: 'WALLET' }),
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokenB}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderId: orderB.id, method: 'WALLET' }),
    ]);

    const results = [resA, resB];
    const paid = results.filter((r) => r.status === 200 && r.body.status === 'PAID');
    const outOfStock = results.filter((r) => r.status === 409 && r.body.code === 'OUT_OF_STOCK');

    expect(paid).toHaveLength(1);
    expect(outOfStock).toHaveLength(1);

    expect(await productStock(prisma, product.id)).toBe(0); // exactly one successful decrement

    // Exactly one order is PAID
    const ordersAfter = await prisma.order.findMany({ where: { id: { in: [orderA.id, orderB.id] } } });
    const paidOrders = ordersAfter.filter((o) => o.status === 'PAID');
    expect(paidOrders).toHaveLength(1);
  });

  /**
  * Graded test (c), case 2 — same requirement, three-way race.
  * Stock 2, three parallel payments: exactly two PAID, one rejected,
  * final stock 0. Proves the lock holds under contention beyond
  * the two-request case.
  */
  it('three parallel payments for stock 2: exactly two PAID, one rejected', async () => {
    const product = await seedProduct(prisma, { stock: 2, price: 35000 });
    const userC = await seedUser(prisma, 'race-c@example.com');
    const tokenC = await loginAs(app, userC.email);

    const orderA = await seedOrder(prisma, userAId, product.id, { qty: 1 });
    const orderB = await seedOrder(prisma, userBId, product.id, { qty: 1 });
    const orderC = await seedOrder(prisma, userC.id, product.id, { qty: 1 });

    const requests = [
      { token: tokenA, order: orderA },
      { token: tokenB, order: orderB },
      { token: tokenC, order: orderC },
    ].map(({ token, order }) =>
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderId: order.id, method: 'WALLET' }),
    );

    const results = await Promise.all(requests);
    const paid = results.filter((r) => r.status === 200 && r.body.status === 'PAID');
    const rejected = results.filter((r) => r.status === 409 && r.body.code === 'OUT_OF_STOCK');

    expect(paid).toHaveLength(2);
    expect(rejected).toHaveLength(1);

    expect(await productStock(prisma, product.id)).toBe(0);
  });

  /**
  * Graded test (c), case 3 — the ingredient model's own race.
  * Two different drinks share one ingredient (20 g of coffee per size S cup,
  * so 25 g for the size M cups seedOrder makes; 30 g in stock: enough for one
  * cup of either, not both). Two parallel payments, one for each drink:
  * exactly one PAID, one 409 OUT_OF_STOCK, and the stock never goes below
  * zero (5 g left).
  */
  it('two drinks sharing the last coffee: exactly one PAID, stock never negative', async () => {
    const coffee = await prisma.ingredient.create({
      data: { id: randomUUID(), name: `E2E shared coffee ${randomUUID()}`, unit: 'GRAM', stock: 30 },
    });
    const [black, milk] = await Promise.all(
      ['E2E đen', 'E2E sữa'].map((name) =>
        prisma.product.create({
          data: {
            id: randomUUID(),
            name,
            price: 35000,
            imageUrl: 'https://example.com/x.jpg',
            recipeItems: { create: { ingredientId: coffee.id, amount: 20 } },
          },
        }),
      ),
    );
    // seedOrder makes size M lines: 25 g of coffee per cup.
    const orderA = await seedOrder(prisma, userAId, black.id, { qty: 1 });
    const orderB = await seedOrder(prisma, userBId, milk.id, { qty: 1 });

    const results = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokenA}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderId: orderA.id, method: 'WALLET' }),
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokenB}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderId: orderB.id, method: 'WALLET' }),
    ]);

    expect(results.filter((r) => r.status === 200 && r.body.status === 'PAID')).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.body.code === 'OUT_OF_STOCK')).toHaveLength(1);
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { id: coffee.id } })).stock).toBe(5);
  });

  /**
  * Graded test (c), case 4 — the last cup, many buyers.
  * The ingredients cover exactly one cup and ten customers pay at the same
  * moment. Whoever's UPDATE reaches the ingredient row first takes it; the
  * other nine wait on the row lock, re-read stock 0 and get 409 OUT_OF_STOCK.
  * Exactly one order is PAID, one payment row is written, and the stock ends
  * at 0, never below. Same scenario as `npm run demo:race`.
  */
  it('ten customers pay for the last cup at once: exactly one PAID, nine 409, stock 0', async () => {
    const product = await seedProduct(prisma, { stock: 1, price: 55000 });
    const buyers = await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const user = await seedUser(prisma, `race-last-cup-${i}@example.com`);
        return { token: await loginAs(app, user.email), order: await seedOrder(prisma, user.id, product.id, { qty: 1 }) };
      }),
    );

    const results = await Promise.all(
      buyers.map(({ token, order }) =>
        request(app.getHttpServer())
          .post('/api/v1/payments')
          .set('Authorization', `Bearer ${token}`)
          .set('Idempotency-Key', randomUUID())
          .send({ orderId: order.id, method: 'WALLET' }),
      ),
    );

    expect(results.filter((r) => r.status === 200 && r.body.status === 'PAID')).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.body.code === 'OUT_OF_STOCK')).toHaveLength(9);
    expect(await productStock(prisma, product.id)).toBe(0);

    const orderIds = buyers.map((b) => b.order.id);
    const orders = await prisma.order.findMany({ where: { id: { in: orderIds } } });
    expect(orders.filter((o) => o.status === 'PAID')).toHaveLength(1);
    expect(orders.filter((o) => o.status === 'PENDING')).toHaveLength(9); // losers keep their order and can retry later
    expect(await prisma.payment.count({ where: { orderId: { in: orderIds } } })).toBe(1);
  });
});
