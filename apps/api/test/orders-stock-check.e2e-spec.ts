import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { createE2EApp } from './setup/e2e-app.js';
import { seedUser } from './setup/fixtures.js';
import { loginAs } from './setup/auth.js';
import { PrismaService } from '../src/common/prisma.service.js';

/**
 * POST /orders refuses an order the stock cannot make (409 OUT_OF_STOCK with details).
 *
 * Proves that:
 * - the check uses recipe x size x qty: 25 g per size S cup, 32 g for M
 *   (125 %, rounded up), 38 g for L (150 %); pieces (cups) do not scale;
 *   exactly enough is accepted, one unit short is refused;
 * - an ingredient shared by several lines and drinks is added up for the whole order;
 * - a topping short of one portion per cup and a drink without a recipe are refused;
 * - `details` names each shortage with needed and available;
 * - a refused order writes nothing: no order, no promotion use, stock unchanged;
 * - an accepted order still does not touch stock (it is taken at payment).
 */
describe('POST /orders checks the stock (ingredients and toppings)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let userId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createE2EApp());
    const user = await seedUser(prisma, 'stock-check@example.com');
    userId = user.id;
    token = await loginAs(app, user.email);
  });

  afterAll(async () => {
    await app.close();
  });

  function seedIngredient(stock: number, unit: 'GRAM' | 'MILLILITER' | 'PIECE' = 'GRAM') {
    return prisma.ingredient.create({
      data: { id: randomUUID(), name: `Kiểm tra kho e2e ${randomUUID()}`, unit, stock },
    });
  }

  function seedDrink(recipe: Array<{ ingredientId: string; amount: number }>) {
    return prisma.product.create({
      data: {
        id: randomUUID(),
        name: `Món kiểm tra kho ${randomUUID()}`,
        price: 30000,
        imageUrl: 'https://example.com/x.jpg',
        recipeItems: { create: recipe },
      },
    });
  }

  type Line = { productId: string; size: 'S' | 'M' | 'L'; qty: number; toppingIds?: string[] };
  const order = (items: Line[], promoCode?: string) =>
    request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ items: items.map((i) => ({ toppingIds: [], ...i })), ...(promoCode ? { promoCode } : {}) });

  const stockOf = async (id: string) => (await prisma.ingredient.findUniqueOrThrow({ where: { id } })).stock;
  const orderCount = () => prisma.order.count({ where: { userId } });

  /** A drink like "Cà phê phin giới hạn": 25 g special coffee + 1 hot cup per size S cup. */
  async function phinDrink(coffeeStock: number, cupStock = 100) {
    const coffee = await seedIngredient(coffeeStock);
    const cup = await seedIngredient(cupStock, 'PIECE');
    const drink = await seedDrink([
      { ingredientId: coffee.id, amount: 25 },
      { ingredientId: cup.id, amount: 1 },
    ]);
    return { coffee, cup, drink };
  }

  const cases: Array<{ name: string; stock: number; size: 'S' | 'M' | 'L'; qty: number; ok: boolean }> = [
    { name: 'S x1, 25 g in stock (exactly enough)', stock: 25, size: 'S', qty: 1, ok: true },
    { name: 'S x1, 24 g in stock (1 g short)', stock: 24, size: 'S', qty: 1, ok: false },
    { name: 'M x1 needs 32 g, 32 g in stock', stock: 32, size: 'M', qty: 1, ok: true },
    { name: 'M x1 needs 32 g, 31 g in stock', stock: 31, size: 'M', qty: 1, ok: false },
    { name: 'L x1 needs 38 g, 38 g in stock', stock: 38, size: 'L', qty: 1, ok: true },
    { name: 'L x1 needs 38 g, 37 g in stock', stock: 37, size: 'L', qty: 1, ok: false },
    { name: 'S x2 needs 50 g, 50 g in stock', stock: 50, size: 'S', qty: 2, ok: true },
    { name: 'S x2 needs 50 g, 49 g in stock', stock: 49, size: 'S', qty: 2, ok: false },
    { name: 'S x1, out of stock (0 g)', stock: 0, size: 'S', qty: 1, ok: false },
  ];

  for (const c of cases) {
    it(`${c.name}: ${c.ok ? '201' : '409 OUT_OF_STOCK'}, stock unchanged`, async () => {
      const { coffee, drink } = await phinDrink(c.stock);
      const ordersBefore = await orderCount();

      const res = await order([{ productId: drink.id, size: c.size, qty: c.qty }]);

      expect(await stockOf(coffee.id)).toBe(c.stock); // creating an order never takes stock
      if (c.ok) {
        expect(res.status).toBe(201);
        expect(res.body.status).toBe('PENDING');
        expect(await orderCount()).toBe(ordersBefore + 1);
      } else {
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('OUT_OF_STOCK');
        const needed = { S: 25, M: 32, L: 38 }[c.size] * c.qty;
        expect(res.body.details).toEqual([
          expect.objectContaining({ type: 'INGREDIENT', id: coffee.id, unit: 'GRAM', needed, available: c.stock }),
        ]);
        expect(await orderCount()).toBe(ordersBefore);
      }
    });
  }

  it('cups (pieces) do not scale with the size: L x1 with one cup left is accepted', async () => {
    const { drink } = await phinDrink(1000, 1);
    expect((await order([{ productId: drink.id, size: 'L', qty: 1 }])).status).toBe(201);
    expect((await order([{ productId: drink.id, size: 'S', qty: 2 }])).status).toBe(409);
  });

  it('adds up an ingredient shared by two drinks in the same order', async () => {
    const milk = await seedIngredient(100, 'MILLILITER');
    const latte = await seedDrink([{ ingredientId: milk.id, amount: 60 }]);
    const bacXiu = await seedDrink([{ ingredientId: milk.id, amount: 50 }]);

    // Each alone fits in 100 ml; together they need 110 ml.
    expect((await order([{ productId: latte.id, size: 'S', qty: 1 }])).status).toBe(201);
    const res = await order([
      { productId: latte.id, size: 'S', qty: 1 },
      { productId: bacXiu.id, size: 'S', qty: 1 },
    ]);

    expect(res.status).toBe(409);
    expect(res.body.details).toEqual([
      expect.objectContaining({ type: 'INGREDIENT', id: milk.id, needed: 110, available: 100 }),
    ]);
  });

  it('lists every shortage: two ingredients and a topping', async () => {
    const coffee = await seedIngredient(10);
    const milk = await seedIngredient(10, 'MILLILITER');
    const drink = await seedDrink([
      { ingredientId: coffee.id, amount: 20 },
      { ingredientId: milk.id, amount: 30 },
    ]);
    const topping = await prisma.topping.create({
      data: { id: randomUUID(), name: `Topping kiểm tra ${randomUUID()}`, price: 5000, stock: 1 },
    });

    const res = await order([{ productId: drink.id, size: 'S', qty: 2, toppingIds: [topping.id] }]);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUT_OF_STOCK');
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'INGREDIENT', id: coffee.id, needed: 40, available: 10 }),
        expect.objectContaining({ type: 'INGREDIENT', id: milk.id, needed: 60, available: 10 }),
        expect.objectContaining({ type: 'TOPPING', id: topping.id, needed: 2, available: 1, unit: 'PORTION' }),
      ]),
    );
    expect(res.body.details).toHaveLength(3);
    expect(res.body.message).toContain('needs 40 g, 10 left');
  });

  it('refuses a drink without a recipe', async () => {
    const drink = await seedDrink([]);

    const res = await order([{ productId: drink.id, size: 'S', qty: 1 }]);

    expect(res.status).toBe(409);
    expect(res.body.details).toEqual([
      expect.objectContaining({ type: 'PRODUCT', id: drink.id, reason: 'NO_RECIPE' }),
    ]);
  });

  it('a refused order does not use the promotion code', async () => {
    const promo = await prisma.promotion.create({
      data: {
        code: `STOCK${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`,
        type: 'PERCENT',
        value: 10,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validTo: new Date('2027-12-31T23:59:59Z'),
      },
    });
    const { drink } = await phinDrink(0);

    const res = await order([{ productId: drink.id, size: 'S', qty: 1 }], promo.code);

    expect(res.status).toBe(409);
    expect((await prisma.promotion.findUniqueOrThrow({ where: { id: promo.id } })).usedCount).toBe(0);
  });
});
