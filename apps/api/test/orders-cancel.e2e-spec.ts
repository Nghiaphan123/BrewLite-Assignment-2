import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { createE2EApp } from './setup/e2e-app.js';
import { productStock, seedProduct, seedUser } from './setup/fixtures.js';
import { loginAs } from './setup/auth.js';
import { PrismaService } from '../src/common/prisma.service.js';

/**
 * The customer cancels their own order: POST /orders/:code/cancel.
 *
 * Proves that:
 * - a PAID order can be cancelled by its owner until the shop starts preparing
 *   it; the cancel refunds the payment (REFUNDED + refunded_at), gives back the
 *   ingredients and the loyalty points (with a REVERSAL row) and the use of the
 *   promotion code;
 * - an unpaid order (PENDING) can be cancelled too, without a refund;
 * - PREPARING or an already cancelled order is 409 INVALID_STATE_TRANSITION;
 * - someone else's order or an unknown code is 404, no token is 401;
 * - the staff cancel also gives back the promotion use.
 */
describe('Customer cancels an order (refund)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let customer: { id: string; email: string };
  let customerToken: string;
  let otherToken: string;
  let adminToken: string;

  beforeAll(async () => {
    ({ app, prisma } = await createE2EApp());
    customer = await seedUser(prisma, 'cancel-e2e@example.com');
    customerToken = await loginAs(app, customer.email);
    const other = await seedUser(prisma, 'cancel-other@example.com');
    otherToken = await loginAs(app, other.email);
    const admin = await seedUser(prisma, 'cancel-admin@example.com');
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    adminToken = await loginAs(app, admin.email);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  async function seedPromotion() {
    return prisma.promotion.create({
      data: {
        code: `CANCEL${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`,
        type: 'PERCENT',
        value: 10,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validTo: new Date('2027-12-31T23:59:59Z'),
        usageLimit: 5,
      },
    });
  }

  async function createOrder(productId: string, qty: number, promoCode?: string) {
    const res = await http()
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ items: [{ productId, size: 'S', qty, toppingIds: [] }], ...(promoCode ? { promoCode } : {}) });
    expect(res.status).toBe(201);
    return res.body as { id: string; code: string; total: number };
  }

  const pay = (orderId: string) =>
    http()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderId, method: 'WALLET' });

  const cancel = (code: string, token = customerToken) =>
    http().post(`/api/v1/orders/${code}/cancel`).set('Authorization', `Bearer ${token}`);

  const points = async () => (await prisma.user.findUniqueOrThrow({ where: { id: customer.id } })).loyaltyPoints;
  const usedCount = async (id: string) => (await prisma.promotion.findUniqueOrThrow({ where: { id } })).usedCount;

  it('cancels a PAID order: refund, ingredients, points and the promotion use come back', async () => {
    const product = await seedProduct(prisma, { stock: 10, price: 40000 });
    const promo = await seedPromotion();
    const pointsBefore = await points();

    const order = await createOrder(product.id, 2, promo.code);
    expect(await usedCount(promo.id)).toBe(1);
    expect((await pay(order.id)).body.status).toBe('PAID');
    expect(await productStock(prisma, product.id)).toBe(8);
    expect(await points()).toBe(pointsBefore + Math.floor(order.total / 1000));

    const res = await cancel(order.code);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: order.code, status: 'CANCELLED', payment: null });
    expect(res.body.refund).toMatchObject({ method: 'WALLET', amount: order.total });
    expect(new Date(res.body.refund.refundedAt).getTime()).not.toBeNaN();

    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(payment.status).toBe('REFUNDED');
    expect(payment.refundedAt).toBeInstanceOf(Date);
    expect(await productStock(prisma, product.id)).toBe(10);
    expect(await points()).toBe(pointsBefore);
    const ledger = await prisma.loyaltyTransaction.findMany({ where: { orderId: order.id }, orderBy: { type: 'asc' } });
    expect(ledger.map((row) => [row.type, row.points])).toEqual([
      ['EARN', Math.floor(order.total / 1000)],
      ['REVERSAL', -Math.floor(order.total / 1000)],
    ]);
    expect(await usedCount(promo.id)).toBe(0);

    // The history shows the refund too.
    const history = await http().get('/api/v1/orders/me').set('Authorization', `Bearer ${customerToken}`);
    const row = history.body.items.find((o: { code: string }) => o.code === order.code);
    expect(row).toMatchObject({ status: 'CANCELLED', refund: { amount: order.total } });
  });

  it('cancels an unpaid PENDING order without a refund and gives back the promotion use', async () => {
    const product = await seedProduct(prisma, { stock: 5 });
    const promo = await seedPromotion();
    const order = await createOrder(product.id, 1, promo.code);
    expect(await usedCount(promo.id)).toBe(1);

    const res = await cancel(order.code);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED', payment: null, refund: null });
    expect(await usedCount(promo.id)).toBe(0);
    expect(await productStock(prisma, product.id)).toBe(5);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('refuses once the shop is preparing the order (409) and changes nothing', async () => {
    const product = await seedProduct(prisma, { stock: 5 });
    const order = await createOrder(product.id, 1);
    expect((await pay(order.id)).body.status).toBe('PAID');
    await http()
      .patch(`/api/v1/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PREPARING' })
      .expect(200);

    const res = await cancel(order.code);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_STATE_TRANSITION');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PREPARING');
    expect(await productStock(prisma, product.id)).toBe(4);
    expect((await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } })).status).toBe('SUCCESS');
  });

  it('cannot cancel twice: the second cancel is 409 and does not refund again', async () => {
    const product = await seedProduct(prisma, { stock: 5 });
    const order = await createOrder(product.id, 1);
    await pay(order.id);
    expect((await cancel(order.code)).status).toBe(200);
    const pointsAfterFirst = await points();

    const second = await cancel(order.code);

    expect(second.status).toBe(409);
    expect(await productStock(prisma, product.id)).toBe(5);
    expect(await points()).toBe(pointsAfterFirst);
  });

  it('two cancels at the same time: one succeeds, the stock comes back once', async () => {
    const product = await seedProduct(prisma, { stock: 5 });
    const order = await createOrder(product.id, 2);
    await pay(order.id);

    const results = await Promise.all([cancel(order.code), cancel(order.code)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await productStock(prisma, product.id)).toBe(5);
  });

  it("someone else's order or an unknown code is 404; no token is 401", async () => {
    const product = await seedProduct(prisma, { stock: 5 });
    const order = await createOrder(product.id, 1);

    const otherUser = await cancel(order.code, otherToken);
    expect(otherUser.status).toBe(404);
    expect(otherUser.body.code).toBe('ORDER_NOT_FOUND');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PENDING');

    const unknown = await cancel('BL-1999-9999');
    expect(unknown.status).toBe(404);

    const anonymous = await http().post(`/api/v1/orders/${order.code}/cancel`);
    expect(anonymous.status).toBe(401);
  });

  it('the staff cancel also gives back the promotion use', async () => {
    const product = await seedProduct(prisma, { stock: 5 });
    const promo = await seedPromotion();
    const order = await createOrder(product.id, 1, promo.code);
    await pay(order.id);

    await http()
      .patch(`/api/v1/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CANCELLED' })
      .expect(200);

    expect(await usedCount(promo.id)).toBe(0);
    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(payment.refundedAt).toBeInstanceOf(Date);
  });
});
