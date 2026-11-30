import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { createE2EApp } from './setup/e2e-app.js';
import { productStock as cupsLeft, seedProduct, seedUser, setProductStock } from './setup/fixtures.js';
import { loginAs } from './setup/auth.js';
import { PrismaService } from '../src/common/prisma.service.js';

/**
 * Stock management for the admin page, and topping stock in the order flow.
 *
 * Proves that:
 * - the admin can list ingredients, record goods receipts, count stock and
 *   edit drink recipes, and a customer cannot; a paid order takes each cup's
 *   recipe (scaled by size) out of ingredient stock and a cancel gives it back;
 * - a paid order takes topping portions out of stock (one per cup), a failed
 *   payment takes nothing, and a cancelled PAID order gives them back;
 * - a topping without enough stock fails the whole payment with 409 OUT_OF_STOCK
 *   and nothing is decremented, even when two payments race for the last portion;
 * - GET /products/:id and GET /cart carry the current stock of drinks and toppings.
 */
describe('Admin stock and topping stock', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let customer: { id: string; email: string };
  let customerToken: string;
  let adminToken: string;

  beforeAll(async () => {
    ({ app, prisma } = await createE2EApp());
    customer = await seedUser(prisma, 'stock-e2e@example.com');
    customerToken = await loginAs(app, customer.email);

    const admin = await seedUser(prisma, 'stock-admin@example.com');
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    adminToken = await loginAs(app, admin.email);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  function seedTopping(stock: number) {
    return prisma.topping.create({
      data: { id: randomUUID(), name: `Topping e2e ${randomUUID()}`, price: 5000, stock },
    });
  }

  async function createOrder(items: Array<{ productId: string; qty: number; toppingIds: string[] }>) {
    const res = await http()
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ items: items.map((item) => ({ ...item, size: 'S' })) });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  const pay = (orderId: string) =>
    http()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderId, method: 'WALLET' });

  const toppingStock = async (id: string) =>
    (await prisma.topping.findUnique({ where: { id } }))!.stock;
  const productStock = (id: string) => cupsLeft(prisma, id);

  describe('admin: ingredients, goods receipts and recipes', () => {
    const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${adminToken}`);

    function seedIngredient(stock: number, unit: 'GRAM' | 'MILLILITER' | 'PIECE' = 'GRAM') {
      return prisma.ingredient.create({
        data: { id: randomUUID(), name: `Nguyên liệu e2e ${randomUUID()}`, unit, stock },
      });
    }

    async function seedDrink(recipe: Array<{ ingredientId: string; amount: number }>) {
      return prisma.product.create({
        data: {
          id: randomUUID(),
          name: `Món e2e ${randomUUID()}`,
          price: 30000,
          imageUrl: 'https://example.com/x.jpg',
          recipeItems: { create: recipe },
        },
      });
    }

    const ingredientStock = async (id: string) =>
      (await prisma.ingredient.findUniqueOrThrow({ where: { id } })).stock;

    it('lists drinks with their recipe and the cups the stock can make', async () => {
      const coffee = await seedIngredient(100); // 5 cups at 20 g
      const cup = await seedIngredient(3, 'PIECE'); // 3 cups
      const drink = await seedDrink([
        { ingredientId: coffee.id, amount: 20 },
        { ingredientId: cup.id, amount: 1 },
      ]);

      const res = await asAdmin(http().get('/api/v1/admin/products'));

      expect(res.status).toBe(200);
      const row = res.body.find((p: { id: string }) => p.id === drink.id);
      expect(row.stock).toBe(3);
      expect(row.recipe).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ ingredientId: coffee.id, unit: 'GRAM', amount: 20, ingredientStock: 100 }),
          expect.objectContaining({ ingredientId: cup.id, unit: 'PIECE', amount: 1, ingredientStock: 3 }),
        ]),
      );
      // The menu shows the same number.
      const menu = await http().get(`/api/v1/products/${drink.id}`);
      expect(menu.body.stock).toBe(3);
    });

    it('creates an ingredient, and refuses a duplicate name (409) or an unknown unit (400)', async () => {
      const name = `Sữa tươi e2e ${randomUUID()}`;

      const created = await asAdmin(http().post('/api/v1/admin/ingredients')).send({
        name,
        unit: 'MILLILITER',
        stock: 2000,
        lowStockThreshold: 500,
      });
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({ name, unit: 'MILLILITER', stock: 2000, lowStockThreshold: 500, lowStock: false });

      const duplicate = await asAdmin(http().post('/api/v1/admin/ingredients')).send({ name, unit: 'GRAM' });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.code).toBe('INGREDIENT_NAME_EXISTS');

      const badUnit = await asAdmin(http().post('/api/v1/admin/ingredients')).send({ name: `${name} 2`, unit: 'KG' });
      expect(badUnit.status).toBe(400);
    });

    it('a goods receipt adds to stock and appears in the receipt history', async () => {
      const sugar = await seedIngredient(50);

      const res = await asAdmin(http().post(`/api/v1/admin/ingredients/${sugar.id}/receipts`)).send({
        quantity: 1000,
        cost: 25000,
        note: 'Nhập 1 kg đường',
      });

      expect(res.status).toBe(201);
      expect(res.body.ingredient).toMatchObject({ id: sugar.id, stock: 1050 });
      expect(res.body.receipt).toMatchObject({ quantity: 1000, cost: 25000, note: 'Nhập 1 kg đường' });
      expect(await ingredientStock(sugar.id)).toBe(1050);

      const history = await asAdmin(http().get('/api/v1/admin/ingredient-receipts'));
      expect(history.status).toBe(200);
      expect(history.body.find((r: { id: string }) => r.id === res.body.receipt.id)).toMatchObject({
        ingredientId: sugar.id,
        quantity: 1000,
        createdBy: 'E2E Customer',
      });
    });

    it('rejects a receipt of 0 or less (400) and an unknown ingredient (404)', async () => {
      const sugar = await seedIngredient(50);
      for (const quantity of [0, -5, 1.5]) {
        const res = await asAdmin(http().post(`/api/v1/admin/ingredients/${sugar.id}/receipts`)).send({ quantity });
        expect(res.status).toBe(400);
      }
      expect(await ingredientStock(sugar.id)).toBe(50);

      for (const id of [randomUUID(), 'not-a-uuid']) {
        const res = await asAdmin(http().post(`/api/v1/admin/ingredients/${id}/receipts`)).send({ quantity: 1 });
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('INGREDIENT_NOT_FOUND');
      }
    });

    it('a stock count replaces the stock; a negative count is 400', async () => {
      const milk = await seedIngredient(800, 'MILLILITER');

      const res = await asAdmin(http().patch(`/api/v1/admin/ingredients/${milk.id}`)).send({ stock: 650 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: milk.id, stock: 650 });

      const bad = await asAdmin(http().patch(`/api/v1/admin/ingredients/${milk.id}`)).send({ stock: -1 });
      expect(bad.status).toBe(400);
      expect(await ingredientStock(milk.id)).toBe(650);
    });

    it('replaces a recipe; refuses an unknown or repeated ingredient (400) and an unknown drink (404)', async () => {
      const coffee = await seedIngredient(1000);
      const milk = await seedIngredient(300, 'MILLILITER');
      const drink = await seedDrink([{ ingredientId: coffee.id, amount: 20 }]);

      const res = await asAdmin(http().put(`/api/v1/admin/products/${drink.id}/recipe`)).send({
        items: [
          { ingredientId: coffee.id, amount: 25 },
          { ingredientId: milk.id, amount: 30 },
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.recipe).toHaveLength(2);
      expect(res.body.stock).toBe(10); // milk: 300 / 30

      const unknown = await asAdmin(http().put(`/api/v1/admin/products/${drink.id}/recipe`)).send({
        items: [{ ingredientId: randomUUID(), amount: 1 }],
      });
      expect(unknown.status).toBe(400);
      expect(unknown.body.code).toBe('INGREDIENT_NOT_FOUND');

      const repeated = await asAdmin(http().put(`/api/v1/admin/products/${drink.id}/recipe`)).send({
        items: [
          { ingredientId: coffee.id, amount: 1 },
          { ingredientId: coffee.id, amount: 2 },
        ],
      });
      expect(repeated.status).toBe(400);
      expect(repeated.body.code).toBe('DUPLICATE_RECIPE_INGREDIENT');

      const empty = await asAdmin(http().put(`/api/v1/admin/products/${drink.id}/recipe`)).send({ items: [] });
      expect(empty.status).toBe(400);

      const noDrink = await asAdmin(http().put(`/api/v1/admin/products/${randomUUID()}/recipe`)).send({
        items: [{ ingredientId: coffee.id, amount: 1 }],
      });
      expect(noDrink.status).toBe(404);
      expect(noDrink.body.code).toBe('PRODUCT_NOT_FOUND');
    });

    it('a paid order takes recipe x size out of stock; cancelling gives back what it took', async () => {
      const coffee = await seedIngredient(1000);
      const milk = await seedIngredient(1000, 'MILLILITER');
      const cup = await seedIngredient(10, 'PIECE');
      const drink = await seedDrink([
        { ingredientId: coffee.id, amount: 20 },
        { ingredientId: milk.id, amount: 30 },
        { ingredientId: cup.id, amount: 1 },
      ]);
      const created = await http()
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ items: [{ productId: drink.id, size: 'L', qty: 2, toppingIds: [] }] });
      expect(created.status).toBe(201);

      expect((await pay(created.body.id)).body.status).toBe('PAID');
      // Size L = 150 %: 30 g coffee and 45 ml milk per cup; cups do not scale.
      expect(await ingredientStock(coffee.id)).toBe(1000 - 60);
      expect(await ingredientStock(milk.id)).toBe(1000 - 90);
      expect(await ingredientStock(cup.id)).toBe(8);

      // The recipe changes after the payment; the cancel still gives back what was taken.
      await asAdmin(http().put(`/api/v1/admin/products/${drink.id}/recipe`)).send({
        items: [{ ingredientId: coffee.id, amount: 50 }],
      });
      const cancel = await asAdmin(http().patch(`/api/v1/admin/orders/${created.body.id}/status`)).send({
        status: 'CANCELLED',
      });
      expect(cancel.status).toBe(200);
      expect(await ingredientStock(coffee.id)).toBe(1000);
      expect(await ingredientStock(milk.id)).toBe(1000);
      expect(await ingredientStock(cup.id)).toBe(10);
    });

    it('a drink whose recipe is removed after the order cannot be paid (409 OUT_OF_STOCK)', async () => {
      // The order is created while the drink still has a recipe; the payment
      // re-checks, because creating an order reserves nothing.
      const coffee = await seedIngredient(1000);
      const drink = await seedDrink([{ ingredientId: coffee.id, amount: 20 }]);
      const created = await http()
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ items: [{ productId: drink.id, size: 'S', qty: 1, toppingIds: [] }] });
      expect(created.status).toBe(201);
      await prisma.recipeItem.deleteMany({ where: { productId: drink.id } });

      const res = await pay(created.body.id);

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OUT_OF_STOCK');
    });

    it('does not let a customer read or change ingredients (403)', async () => {
      const sugar = await seedIngredient(40);

      const list = await http().get('/api/v1/admin/ingredients').set('Authorization', `Bearer ${customerToken}`);
      const receipt = await http()
        .post(`/api/v1/admin/ingredients/${sugar.id}/receipts`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ quantity: 99 });

      expect(list.status).toBe(403);
      expect(receipt.status).toBe(403);
      expect(await ingredientStock(sugar.id)).toBe(40);
    });
  });

  describe('topping stock in the payment', () => {
    it('a paid order takes one topping portion per cup', async () => {
      const product = await seedProduct(prisma, { stock: 10 });
      const topping = await seedTopping(5);
      const order = await createOrder([{ productId: product.id, qty: 2, toppingIds: [topping.id] }]);

      const res = await pay(order.id);

      expect(res.body.status).toBe('PAID');
      expect(await toppingStock(topping.id)).toBe(3);
      expect(await productStock(product.id)).toBe(8);
    });

    it('topping runs short between order and payment: 409 OUT_OF_STOCK and nothing changes', async () => {
      const product = await seedProduct(prisma, { stock: 10 });
      const topping = await seedTopping(3);
      // 2 + 1 = 3 portions needed across two lines: enough when the order is created.
      const order = await createOrder([
        { productId: product.id, qty: 2, toppingIds: [topping.id] },
        { productId: product.id, qty: 1, toppingIds: [topping.id] },
      ]);
      // Another customer takes one portion before this order is paid.
      await prisma.topping.update({ where: { id: topping.id }, data: { stock: 2 } });
      const pointsBefore = (await prisma.user.findUnique({ where: { id: customer.id } }))!.loyaltyPoints;

      const res = await pay(order.id);

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OUT_OF_STOCK');
      expect(await toppingStock(topping.id)).toBe(2);
      expect(await productStock(product.id)).toBe(10);
      expect((await prisma.order.findUnique({ where: { id: order.id } }))?.status).toBe('PENDING');
      expect((await prisma.user.findUnique({ where: { id: customer.id } }))!.loyaltyPoints).toBe(pointsBefore);
      expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
    });

    it('a failed payment does not touch topping stock', async () => {
      const product = await seedProduct(prisma, { stock: 10 });
      const topping = await seedTopping(5);
      const order = await createOrder([{ productId: product.id, qty: 1, toppingIds: [topping.id] }]);

      process.env.PAYMENT_MOCK_MODE = 'failure';
      try {
        const res = await pay(order.id);
        expect(res.body.status).toBe('PAYMENT_FAILED');
      } finally {
        delete process.env.PAYMENT_MOCK_MODE;
      }

      expect(await toppingStock(topping.id)).toBe(5);
    });

    it('cancelling a PAID order gives the topping portions back', async () => {
      const product = await seedProduct(prisma, { stock: 10 });
      const topping = await seedTopping(6);
      const order = await createOrder([{ productId: product.id, qty: 3, toppingIds: [topping.id] }]);
      expect((await pay(order.id)).body.status).toBe('PAID');
      expect(await toppingStock(topping.id)).toBe(3);

      const res = await http()
        .patch(`/api/v1/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELLED' });

      expect(res.status).toBe(200);
      expect(await toppingStock(topping.id)).toBe(6);
      expect(await productStock(product.id)).toBe(10);
    });

    it('two payments racing for the last topping portion: exactly one PAID', async () => {
      const topping = await seedTopping(1);
      // Different drinks with plenty of stock, so only the topping is contested.
      const first = await seedProduct(prisma, { stock: 10 });
      const second = await seedProduct(prisma, { stock: 10 });
      const orderA = await createOrder([{ productId: first.id, qty: 1, toppingIds: [topping.id] }]);
      const orderB = await createOrder([{ productId: second.id, qty: 1, toppingIds: [topping.id] }]);

      const results = await Promise.all([pay(orderA.id), pay(orderB.id)]);

      const paid = results.filter((r) => r.body.status === 'PAID');
      const rejected = results.filter((r) => r.status === 409);
      expect(paid).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].body.code).toBe('OUT_OF_STOCK');
      expect(await toppingStock(topping.id)).toBe(0);
    });
  });

  describe('stock in product detail and saved cart', () => {
    it('GET /products/:id gives each topping its stock', async () => {
      const product = await seedProduct(prisma, { stock: 4 });
      const topping = await seedTopping(0);

      const res = await http().get(`/api/v1/products/${product.id}`);

      expect(res.status).toBe(200);
      expect(res.body.toppings.find((t: { id: string }) => t.id === topping.id)).toMatchObject({ stock: 0 });
    });

    it('GET /cart gives the current stock of each drink and topping', async () => {
      const product = await seedProduct(prisma, { stock: 9 });
      const topping = await seedTopping(3);
      const put = await http()
        .put('/api/v1/cart')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ items: [{ productId: product.id, size: 'M', qty: 2, toppingIds: [topping.id] }] });
      expect(put.status).toBe(200);

      // Stock changes after the cart was saved (another customer bought the last ones).
      await setProductStock(prisma, product.id, 1);
      await prisma.topping.update({ where: { id: topping.id }, data: { stock: 0 } });

      const res = await http().get('/api/v1/cart').set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      const line = res.body.items.find((item: { productId: string }) => item.productId === product.id);
      expect(line.product.stock).toBe(1);
      expect(line.toppings).toEqual([expect.objectContaining({ id: topping.id, stock: 0 })]);
    });
  });
});
