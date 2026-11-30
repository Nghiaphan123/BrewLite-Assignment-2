// BrewLite - seed data (C-03)
//
// Run with `npm run db:seed` (Prisma runs `tsx prisma/seed.ts`, see prisma.config.ts).
// The seed is repeatable: every row has a fixed key and is upserted, so running it
// twice does not create duplicates (NFR-12, test DB-T02).
//
// Data volume follows decision 12 (performance method): about 30 products and
// 10 users, bcrypt cost 10. Prices are whole VND. Drinks have no stock of
// their own: each has a recipe of ingredients, and ingredients have the stock.
// Promotions follow.
//
// All data is synthetic. Do not put real customer data here.
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { config } from 'dotenv';
import { PrismaClient } from '../src/generated/prisma/client.js';

config({ path: ['.env', '../../.env'], quiet: true });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

/** Fixed UUIDs keep the seed repeatable. Prefix by table, suffix by number. */
const id = (prefix: string, n: number): string =>
  `${prefix}-0000-4000-8000-${n.toString().padStart(12, '0')}`;

const BCRYPT_COST = 10;
/** Demo password for every seeded user. Override with SEED_USER_PASSWORD. */
const SEED_USER_PASSWORD = process.env.SEED_USER_PASSWORD ?? 'Brewlite@123';
const SEED_USER_COUNT = 10;

// ---------------------------------------------------------------- Ingredients
//
// What the shop buys. Stock and recipe amounts are whole grams (g),
// millilitres (ml) or pieces. The opening stock is for a fresh database only:
// re-running the seed does not reset live stock (it comes from goods receipts
// on the admin page, and payments take it out).

type Unit = 'GRAM' | 'MILLILITER' | 'PIECE';

/** key -> [name, unit, opening stock, low-stock threshold] */
const ingredients = {
  robusta: ['Cà phê Robusta rang xay', 'GRAM', 5000, 1000],
  arabica: ['Cà phê Arabica (espresso)', 'GRAM', 3000, 600],
  condensedMilk: ['Sữa đặc', 'MILLILITER', 5000, 1000],
  freshMilk: ['Sữa tươi không đường', 'MILLILITER', 10000, 2000],
  sugar: ['Đường cát trắng', 'GRAM', 5000, 1000],
  syrup: ['Nước đường', 'MILLILITER', 3000, 500],
  salt: ['Muối biển', 'GRAM', 500, 100],
  cream: ['Kem tươi (whipping cream)', 'MILLILITER', 3000, 500],
  egg: ['Trứng gà', 'PIECE', 60, 12],
  coconut: ['Nước cốt dừa', 'MILLILITER', 3000, 500],
  caramel: ['Sốt caramel', 'MILLILITER', 1500, 300],
  cocoa: ['Bột cacao', 'GRAM', 2000, 400],
  orange: ['Cam tươi', 'PIECE', 80, 15],
  lemongrass: ['Sả cây', 'GRAM', 500, 100],
  blackTea: ['Trà đen', 'GRAM', 1000, 200],
  lotusTea: ['Trà sen', 'GRAM', 600, 120],
  oolong: ['Trà ô long', 'GRAM', 800, 150],
  peach: ['Đào ngâm', 'PIECE', 300, 60],
  lychee: ['Vải ngâm', 'PIECE', 300, 60],
  creamer: ['Bột kem béo', 'GRAM', 3000, 500],
  matcha: ['Bột matcha', 'GRAM', 1000, 200],
  cookie: ['Bánh cookie socola', 'PIECE', 100, 20],
  avocado: ['Bơ sáp', 'GRAM', 3000, 600],
  mango: ['Xoài cát', 'GRAM', 3000, 600],
  watermelon: ['Dưa hấu', 'GRAM', 5000, 1000],
  yogurt: ['Sữa chua', 'PIECE', 60, 12],
  blueberry: ['Mứt việt quất', 'GRAM', 1000, 200],
  ice: ['Đá viên', 'GRAM', 50000, 10000],
  coldCup: ['Ly nhựa + nắp (ly lạnh)', 'PIECE', 500, 100],
  hotCup: ['Ly giấy + nắp (ly nóng)', 'PIECE', 300, 60],
  // Enough for exactly one cup on purpose: the out-of-stock and concurrency
  // demos use "Cà phê phin giới hạn" (AC-05, AC-06).
  specialPhin: ['Cà phê phin đặc biệt', 'GRAM', 25, 0],
} satisfies Record<string, [string, Unit, number, number]>;

type IngredientKey = keyof typeof ingredients;

// ---------------------------------------------------------------- Menu and recipes
//
// [name, size S price in VND, recipe]. A recipe amount is for one size S cup;
// sizes M and L use 125 % and 150 % of the grams and millilitres (pieces stay
// the same), see apps/api/src/modules/inventory/recipe.ts.

type Recipe = Partial<Record<IngredientKey, number>>;

const products: Array<[string, number, Recipe]> = [
  ['Cà phê đen', 25000, { robusta: 20, sugar: 10, ice: 150, coldCup: 1 }],
  ['Cà phê sữa', 29000, { robusta: 20, condensedMilk: 30, ice: 150, coldCup: 1 }],
  ['Bạc xỉu', 32000, { robusta: 10, condensedMilk: 30, freshMilk: 80, ice: 150, coldCup: 1 }],
  ['Cà phê muối', 35000, { robusta: 20, condensedMilk: 20, cream: 30, salt: 1, ice: 150, coldCup: 1 }],
  ['Cà phê trứng', 39000, { robusta: 20, egg: 1, condensedMilk: 20, sugar: 10, hotCup: 1 }],
  ['Cà phê cốt dừa', 39000, { robusta: 20, coconut: 40, condensedMilk: 20, ice: 150, coldCup: 1 }],
  ['Espresso', 30000, { arabica: 18, hotCup: 1 }],
  ['Americano', 35000, { arabica: 18, ice: 150, coldCup: 1 }],
  ['Cappuccino', 45000, { arabica: 18, freshMilk: 120, hotCup: 1 }],
  ['Latte', 45000, { arabica: 18, freshMilk: 180, hotCup: 1 }],
  ['Caramel Macchiato', 49000, { arabica: 18, freshMilk: 150, caramel: 20, ice: 150, coldCup: 1 }],
  ['Mocha', 49000, { arabica: 18, freshMilk: 150, cocoa: 15, sugar: 10, hotCup: 1 }],
  ['Cold Brew', 45000, { arabica: 25, ice: 150, coldCup: 1 }],
  ['Cold Brew cam sả', 49000, { arabica: 25, orange: 1, lemongrass: 5, syrup: 15, ice: 150, coldCup: 1 }],
  ['Trà đào cam sả', 39000, { blackTea: 5, peach: 3, orange: 1, lemongrass: 5, syrup: 20, ice: 150, coldCup: 1 }],
  ['Trà vải', 39000, { blackTea: 5, lychee: 4, syrup: 20, ice: 150, coldCup: 1 }],
  ['Trà sen vàng', 42000, { lotusTea: 5, freshMilk: 50, syrup: 20, ice: 150, coldCup: 1 }],
  ['Trà ô long sữa', 39000, { oolong: 5, freshMilk: 100, syrup: 15, ice: 150, coldCup: 1 }],
  ['Trà sữa trân châu', 35000, { blackTea: 5, creamer: 25, sugar: 20, ice: 150, coldCup: 1 }],
  ['Trà xanh Matcha Latte', 45000, { matcha: 5, freshMilk: 180, syrup: 15, ice: 150, coldCup: 1 }],
  ['Matcha đá xay', 52000, { matcha: 8, freshMilk: 120, cream: 30, sugar: 20, ice: 200, coldCup: 1 }],
  ['Cookie đá xay', 52000, { cookie: 2, freshMilk: 120, cream: 30, sugar: 15, ice: 200, coldCup: 1 }],
  ['Chocolate nóng', 42000, { cocoa: 25, freshMilk: 200, sugar: 10, hotCup: 1 }],
  ['Chocolate đá xay', 52000, { cocoa: 25, freshMilk: 120, cream: 30, sugar: 15, ice: 200, coldCup: 1 }],
  ['Sinh tố bơ', 45000, { avocado: 150, condensedMilk: 30, freshMilk: 50, ice: 150, coldCup: 1 }],
  ['Sinh tố xoài', 42000, { mango: 150, condensedMilk: 20, freshMilk: 50, ice: 150, coldCup: 1 }],
  ['Nước ép cam', 39000, { orange: 3, syrup: 10, ice: 100, coldCup: 1 }],
  ['Nước ép dưa hấu', 35000, { watermelon: 300, syrup: 10, ice: 100, coldCup: 1 }],
  ['Yogurt việt quất', 42000, { yogurt: 1, blueberry: 30, freshMilk: 50, ice: 150, coldCup: 1 }],
  // Low stock on purpose: one cup, used by the out-of-stock and concurrency demos (AC-05, AC-06).
  ['Cà phê phin giới hạn', 55000, { specialPhin: 25, hotCup: 1 }],
];

const ingredientKeys = Object.keys(ingredients) as IngredientKey[];
const ingredientId = (key: IngredientKey): string => id('50000000', ingredientKeys.indexOf(key) + 1);

/** Topping price is +5,000 VND each (decision 6). */
const toppings: string[] = [
  'Trân châu đen',
  'Thạch cà phê',
  'Kem cheese',
  'Shot espresso',
  'Thạch đào',
];
const TOPPING_PRICE = 5000;

async function seedIngredients(): Promise<void> {
  for (const key of ingredientKeys) {
    const [name, unit, stock, lowStockThreshold] = ingredients[key];
    await prisma.ingredient.upsert({
      where: { id: ingredientId(key) },
      // Re-running the seed keeps live stock (receipts and payments change it).
      update: { name, unit },
      create: { id: ingredientId(key), name, unit, stock, lowStockThreshold },
    });
  }
}

async function seedProducts(): Promise<void> {
  for (const [index, [name, price, recipe]] of products.entries()) {
    const productId = id('10000000', index + 1);
    const imageUrl = `/images/products/${index + 1}.jpg`;
    await prisma.product.upsert({
      where: { id: productId },
      update: { name, price, imageUrl },
      create: { id: productId, name, price, imageUrl },
    });
    // A recipe the admin already edited is kept; only a drink without one gets the seed recipe.
    const hasRecipe = await prisma.recipeItem.count({ where: { productId } });
    if (hasRecipe === 0) {
      await prisma.recipeItem.createMany({
        data: (Object.entries(recipe) as Array<[IngredientKey, number]>).map(([key, amount]) => ({
          productId,
          ingredientId: ingredientId(key),
          amount,
        })),
      });
    }
  }
}

async function seedToppings(): Promise<void> {
  for (const [index, name] of toppings.entries()) {
    await prisma.topping.upsert({
      where: { id: id('20000000', index + 1) },
      update: { name, price: TOPPING_PRICE, active: true, stock: 50 },
      create: { id: id('20000000', index + 1), name, price: TOPPING_PRICE, stock: 50 },
    });
  }
}

async function seedUsers(): Promise<void> {
  const adminPasswordHash = await bcrypt.hash('123456', BCRYPT_COST);
  await prisma.user.upsert({
    where: { email: 'admin@brewlite.vn' },
    update: { name: 'admin', role: 'ADMIN', passwordHash: adminPasswordHash },
    create: {
      id: id('30000000', 999),
      name: 'admin',
      email: 'admin@brewlite.vn',
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
    },
  });
  const passwordHash = await bcrypt.hash(SEED_USER_PASSWORD, BCRYPT_COST);
  for (let n = 1; n <= SEED_USER_COUNT; n++) {
    const email = `customer${n.toString().padStart(2, '0')}@brewlite.test`;
    await prisma.user.upsert({
      where: { email },
      // Existing users keep their password and points.
      update: {},
      create: {
        id: id('30000000', n),
        name: `Customer ${n.toString().padStart(2, '0')}`,
        email,
        passwordHash,
      },
    });
  }
}

async function seedPromotions(): Promise<void> {
  const validFrom = new Date('2026-01-01T00:00:00Z');
  const validTo = new Date('2027-12-31T23:59:59Z');
  const promotions = [
    // 10 percent off, no minimum (ADR 009).
    { code: 'BREW10', type: 'PERCENT' as const, value: 10, minOrderTotal: 0 },
    // 20,000 VND off. The minimum keeps the discount below the subtotal (decision 16).
    {
      code: 'WELCOME20K',
      type: 'FIXED' as const,
      value: 20000,
      minOrderTotal: 50000,
    },
  ];
  for (const [index, promo] of promotions.entries()) {
    await prisma.promotion.upsert({
      where: { code: promo.code },
      // usedCount is live data and is not reset.
      update: { ...promo, validFrom, validTo, active: true },
      create: { id: id('40000000', index + 1), ...promo, validFrom, validTo },
    });
  }
}

async function main(): Promise<void> {
  await seedIngredients();
  await seedProducts();
  await seedToppings();
  await seedUsers();
  await seedPromotions();
  const [productCount, ingredientCount, recipeCount, toppingCount, userCount, promotionCount] =
    await Promise.all([
      prisma.product.count(),
      prisma.ingredient.count(),
      prisma.recipeItem.count(),
      prisma.topping.count(),
      prisma.user.count(),
      prisma.promotion.count(),
    ]);
  console.log(
    `Seed done: ${productCount} products, ${ingredientCount} ingredients, ` +
      `${recipeCount} recipe lines, ${toppingCount} toppings, ` +
      `${userCount} users, ${promotionCount} promotions.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
