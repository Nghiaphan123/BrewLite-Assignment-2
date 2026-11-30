import { PrismaService } from '../../src/common/prisma.service.js';
import { randomUUID, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export async function seedUser(
  prisma: PrismaService,
  email?: string,
  password = 'correct-horse-battery-1',
) {
  // Ensure email uniqueness across test runs. If an email is provided, append a UUID to the local part.
  // If no email is provided, generate a random one.
  const finalEmail = email
    ? `${email.split('@')[0]}-${randomUUID()}@${email.split('@')[1]}`
    : `e2e-${randomUUID()}@example.com`;
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: 'E2E Customer',
      email: finalEmail,
      passwordHash: hashPassword(password),
      loyaltyPoints: 0,
    },
  });
}

/**
 * A drink with a one-line recipe: one piece of its own ingredient per cup, with
 * `stock` pieces in stock. Pieces do not scale with the size, so the drink can
 * make exactly `stock` cups of any size, and no other test touches the
 * ingredient. Tests read and change the cups left with productStock /
 * setProductStock.
 */
export async function seedProduct(
  prisma: PrismaService,
  overrides: { stock?: number; price?: number; name?: string } = {},
) {
  const product = await prisma.product.create({
    data: {
      id: randomUUID(),
      name: overrides.name ?? 'Cà phê sữa',
      price: overrides.price ?? 35000,
      imageUrl: 'https://example.com/x.jpg',
    },
  });
  await prisma.ingredient.create({
    data: {
      id: randomUUID(),
      name: `E2E ingredient ${product.id}`,
      unit: 'PIECE',
      stock: overrides.stock ?? 10,
      recipeItems: { create: { productId: product.id, amount: 1 } },
    },
  });
  return product;
}

/** The ingredient seedProduct made for this drink. */
async function ownIngredient(prisma: PrismaService, productId: string) {
  return prisma.ingredient.findUniqueOrThrow({ where: { name: `E2E ingredient ${productId}` } });
}

/** Cups left of a drink made by seedProduct (= pieces of its ingredient in stock). */
export async function productStock(prisma: PrismaService, productId: string): Promise<number> {
  return (await ownIngredient(prisma, productId)).stock;
}

export async function setProductStock(prisma: PrismaService, productId: string, stock: number) {
  const ingredient = await ownIngredient(prisma, productId);
  await prisma.ingredient.update({ where: { id: ingredient.id }, data: { stock } });
}

export async function seedOrder(
  prisma: PrismaService,
  userId: string,
  productId: string,
  overrides: { qty?: number; total?: number } = {},
) {
  const qty = overrides.qty ?? 1;
  const total = overrides.total ?? 35000 * qty;
  const now = new Date();
  const year = now.getFullYear();
  // A UUID suffix: 4 random digits collide with earlier test rows and the order code sequence.
  const code = `BL-${year}-TEST-${randomUUID()}`;

  return prisma.order.create({
    data: {
      id: randomUUID(),
      code,
      userId,
      status: 'PENDING',
      subtotal: total,
      discountAmount: 0,
      total,
      items: {
        create: [
          {
            id: randomUUID(),
            productId,
            size: 'M',
            qty,
            unitPrice: 35000,
            lineTotal: total,
          },
        ],
      },
    },
    include: { items: true },
  });
}

/** Compute the same hash the payments service computes for idempotency. */
export function hashPaymentRequest(input: { orderId: string; method: string }): string {
  const canonical = JSON.stringify({ orderId: input.orderId, method: input.method });
  return createHash('sha256').update(canonical).digest('hex');
}
