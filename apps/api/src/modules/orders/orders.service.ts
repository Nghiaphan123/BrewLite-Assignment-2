/**
 * OrdersService — order use cases: creation, lookup, and status transitions.
 *
 * Why it exists:
 * - The controller maps HTTP; this service owns the business operations on an
 *   order. Status changes go through assertTransition (order-state-machine.ts)
 *   so no caller can write an illegal status.
 *
 * Current operations:
 * - create(userId, items, promoCode?): creates a PENDING order with computed
 *   subtotal, optional discount, and total. An order the current stock cannot
 *   make (ingredients by recipe x size x qty, topping portions, a drink with
 *   no recipe) is refused with 409 OUT_OF_STOCK and `details`. Nothing is
 *   reserved or decremented here (ADR 0004 D1): the payment checks again, so
 *   two customers racing for the last cup can both create an order but only
 *   one can pay.
 * - findById(orderId): read an order with its items, 404 if missing.
 * - transition(orderId, nextStatus): inside a transaction, read the order,
 *   assert a manual (non-payment) transition, write the new status. Used by
 *   the admin/barista endpoints. Cancelling a PAID order restores the
 *   ingredients and topping stock the payment took and takes back the loyalty
 *   points in the same transaction.
 *
 * Lookup strategy:
 * - Currently looks up by `id` only. The API contract (§11) specifies orders
 *   are keyed by `code` in URLs (format BL-YYYY-NNNN). Both methods should
 *   try `id` first, then fall back to `code`.
 *
 * Boundary:
 * - Depends on PrismaService (common/), PromotionsService (promotions/),
 *   and assertManualTransition (this feature).
 * - Throws Nest exceptions (NotFoundException, BadRequestException); the
 *   global filter formats them into the ADR 0005 C3 envelope.
 */

import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { LoyaltyTransactionType, OrderStatus } from '../../generated/prisma/enums.js';
import { assertManualTransition } from './order-state-machine.js';
import { calculateUnitPrice } from './pricing.js';
import { PromotionsService } from '../promotions/promotions.service.js';
import { loyaltyPointsFor } from '../payments/loyalty.js';
import { toppingUsage } from './topping-usage.js';
import {
  findShortages,
  ingredientUsage,
  type IngredientUnitName,
  type RecipeLine,
} from '../inventory/recipe.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CreateOrderItemInput {
  productId: string;
  size: 'S' | 'M' | 'L';
  toppingIds?: string[];
  qty: number;
}

const orderItemDetails = {
  product: { select: { name: true } },
  toppings: { include: { topping: { select: { name: true } } } },
} satisfies Prisma.OrderItemInclude;

type OrderItemWithDetails = Prisma.OrderItemGetPayload<{ include: typeof orderItemDetails }>;

/** Order pages show what was bought; topping prices are the snapshot from order time. */
function toOrderItemResponse(item: OrderItemWithDetails) {
  return {
    productId: item.productId,
    name: item.product.name,
    size: item.size,
    qty: item.qty,
    lineTotal: item.lineTotal,
    toppings: item.toppings.map((topping) => ({
      id: topping.toppingId,
      name: topping.topping.name,
      price: topping.unitPrice,
    })),
  };
}

/** The refunded payment of a cancelled PAID order, if any. */
const REFUND_PAYMENT = {
  where: { status: 'REFUNDED' },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { method: true, amount: true, refundedAt: true, createdAt: true },
} satisfies Prisma.Order$paymentsArgs;

/** `refund` on order responses: null unless the order was paid and then cancelled. */
function toRefundResponse(
  payment: { method: string; amount: number; refundedAt: Date | null; createdAt: Date } | undefined,
) {
  if (!payment) return null;
  return {
    method: payment.method,
    amount: payment.amount,
    // Rows refunded before refunded_at was written have no time; the payment time is the best known.
    refundedAt: payment.refundedAt ?? payment.createdAt,
  };
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly promotionsService: PromotionsService,
  ) { }

  /**
   * Creates a new PENDING order.
   * Computes subtotal from server prices, applies promo if provided,
   * generates order code BL-YYYY-NNNN using a DB sequence.
   * Refuses an order the stock cannot make (409 OUT_OF_STOCK) but does NOT
   * reserve or decrement stock (stock decrements at PAID per ADR 0004 D1).
   * Validates topping IDs and uses their actual prices.
   */
  async create(
    userId: string,
    items: CreateOrderItemInput[],
    promoCode?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Load products and compute subtotal from server prices
      const products = await Promise.all(items.map(i =>
        tx.product.findUnique({ where: { id: i.productId } })),
      );
      const productPrices = products.map((product, idx) => {
        if (!product) {
          throw new NotFoundException({
            statusCode: 404,
            error: 'Not Found',
            message: `Product ${items[idx].productId} not found`,
            code: 'PRODUCT_NOT_FOUND',
          });
        }
        return product.price;
      });

      // 1b. Validate toppings and build price map
      const allToppingIds = items.flatMap(i => i.toppingIds ?? []);
      const uniqueToppingIds = [...new Set(allToppingIds)];
      const toppings = await tx.topping.findMany({
        where: { id: { in: uniqueToppingIds } },
      });
      const toppingMap = new Map(toppings.map(t => [t.id, t]));

      for (const item of items) {
        for (const toppingId of item.toppingIds ?? []) {
          const topping = toppingMap.get(toppingId);
          if (!topping) {
            throw new BadRequestException({
              statusCode: 400,
              error: 'Bad Request',
              message: `Topping ${toppingId} not found`,
              code: 'TOPPING_NOT_FOUND',
            });
          }
          if (!topping.active) {
            throw new BadRequestException({
              statusCode: 400,
              error: 'Bad Request',
              message: `Topping ${toppingId} is not available`,
              code: 'TOPPING_INACTIVE',
            });
          }
        }
      }

      // 1c. Refuse an order the stock cannot make right now (ingredients by
      // recipe x size x qty, and topping portions). Nothing is reserved: the
      // payment re-checks with a conditional UPDATE (ADR 0004 D1).
      await this.assertStockCovers(tx, items, toppingMap);

      // Compute unit prices (size S price + size surcharge + toppings) and subtotal
      const unitPrices = items.map((i, idx) => calculateUnitPrice(
        productPrices[idx],
        i.size,
        (i.toppingIds ?? []).map(tid => toppingMap.get(tid)!.price),
      ));
      const subtotal = items.reduce((sum, i, idx) => sum + unitPrices[idx] * i.qty, 0);

      // 2. Apply promo if provided
      let discountAmount = 0;
      if (promoCode) {
        discountAmount = await this.promotionsService.applyToOrder(
          tx, promoCode, subtotal,
        );
      }
      const total = subtotal - discountAmount;

      // 3. Generate order code (BL-YYYY-NNNN) using DB sequence
      const code = await this.generateOrderCode(tx);

      // 4. Create Order + OrderItems with correct topping prices
      return tx.order.create({
        data: {
          code,
          userId,
          status: 'PENDING',
          subtotal,
          discountAmount,
          total,
          promoCode: promoCode ?? null,
          items: {
            create: items.map((i, idx) => {
              const unitPrice = unitPrices[idx];
              return {
                productId: i.productId,
                size: i.size,
                qty: i.qty,
                unitPrice,
                lineTotal: unitPrice * i.qty,
                toppings: {
                  create: (i.toppingIds ?? []).map(toppingId => ({
                    toppingId,
                    unitPrice: toppingMap.get(toppingId)!.price,
                  })),
                },
              };
            }),
          },
        },
        include: { items: true },
      });
    });
  }

  /**
   * 409 OUT_OF_STOCK when the current stock cannot make the whole order:
   * a drink without a recipe, an ingredient short of recipe x size x qty
   * (added up across lines and drinks), or a topping short of one portion per
   * cup. `details` lists every shortage with what is needed and what is left,
   * so the client (or a tester) sees exactly why.
   */
  private async assertStockCovers(
    tx: Prisma.TransactionClient,
    items: CreateOrderItemInput[],
    toppingMap: Map<string, { id: string; name: string; stock: number }>,
  ) {
    const productIds = [...new Set(items.map((item) => item.productId))];
    const [recipes, products] = await Promise.all([
      tx.recipeItem.findMany({
        where: { productId: { in: productIds } },
        select: {
          productId: true,
          ingredientId: true,
          amount: true,
          ingredient: { select: { name: true, unit: true, stock: true } },
        },
      }),
      tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } }),
    ]);

    const recipeByProduct = new Map<string, RecipeLine[]>();
    const ingredientInfo = new Map<string, { name: string; unit: IngredientUnitName; stock: number }>();
    for (const row of recipes) {
      const lines = recipeByProduct.get(row.productId) ?? [];
      lines.push({ ingredientId: row.ingredientId, amount: row.amount, unit: row.ingredient.unit });
      recipeByProduct.set(row.productId, lines);
      ingredientInfo.set(row.ingredientId, row.ingredient);
    }

    const details: Array<Record<string, unknown>> = [];
    for (const product of products) {
      if (!recipeByProduct.has(product.id)) {
        details.push({ type: 'PRODUCT', id: product.id, name: product.name, reason: 'NO_RECIPE' });
      }
    }

    const ingredientsNeeded = ingredientUsage(
      items
        .filter((item) => recipeByProduct.has(item.productId))
        .map((item) => ({ size: item.size, qty: item.qty, recipe: recipeByProduct.get(item.productId)! })),
    );
    const ingredientStock = new Map([...ingredientInfo].map(([id, info]) => [id, info.stock]));
    for (const shortage of findShortages(ingredientsNeeded, ingredientStock)) {
      const info = ingredientInfo.get(shortage.id)!;
      details.push({ type: 'INGREDIENT', ...shortage, name: info.name, unit: info.unit });
    }

    const toppingsNeeded = toppingUsage(
      items.map((item) => ({ qty: item.qty, toppingIds: item.toppingIds ?? [] })),
    );
    const toppingStock = new Map([...toppingMap].map(([id, topping]) => [id, topping.stock]));
    for (const shortage of findShortages(toppingsNeeded, toppingStock)) {
      details.push({ type: 'TOPPING', ...shortage, name: toppingMap.get(shortage.id)!.name, unit: 'PORTION' });
    }

    if (details.length > 0) {
      const unitLabel: Record<string, string> = { GRAM: 'g', MILLILITER: 'ml', PIECE: 'pcs', PORTION: 'portions' };
      const parts = details.map((d) =>
        d.reason === 'NO_RECIPE'
          ? `${d.name} (no recipe)`
          : `${d.name} (needs ${d.needed} ${unitLabel[d.unit as string]}, ${d.available} left)`,
      );
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `Not enough stock for this order: ${parts.join('; ')}`,
        code: 'OUT_OF_STOCK',
        details,
      });
    }
  }

  /**
   * Generates a unique order code in format BL-YYYY-NNNN.
   * Uses a global DB sequence (order_code_seq); the year prefix is cosmetic.
   * The sequence makes collisions impossible in practice.
   */
  private async generateOrderCode(tx: Prisma.TransactionClient): Promise<string> {
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`
      SELECT nextval('order_code_seq') AS nextval
    `;
    const year = new Date().getFullYear();
    return `BL-${year}-${String(Number(nextval)).padStart(4, '0')}`;
  }

  async findById(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: `Order ${orderId} not found`,
        code: 'ORDER_NOT_FOUND',
      });
    }
    return order;
  }

  /** Caller's order history, newest first. Empty history is { items: [], total: 0 }. */
  async listMine(userId: string) {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        status: true,
        total: true,
        createdAt: true,
        items: { include: orderItemDetails },
        payments: REFUND_PAYMENT,
      },
    });
    const items = orders.map(({ payments, ...order }) => ({
      ...order,
      items: order.items.map(toOrderItemResponse),
      refund: toRefundResponse(payments[0]),
    }));
    return { items, total: items.length };
  }

  /**
   * Owner-scoped order detail keyed by BL-YYYY-NNNN.
   * A missing code and another user's code both return 404 ORDER_NOT_FOUND.
   */
  async findByCode(userId: string, code: string) {
    const order = await this.prisma.order.findUnique({
      where: { code },
      include: {
        items: { include: orderItemDetails },
        // The latest attempt that took money: SUCCESS, or REFUNDED once the
        // paid order was cancelled. A failed attempt is not a payment here.
        payments: {
          where: { status: { in: ['SUCCESS', 'REFUNDED'] } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!order || order.userId !== userId) this.orderNotFound('Order not found');

    const latest = order.payments[0];
    const paid = latest?.status === 'SUCCESS' ? latest : undefined;
    return {
      id: order.id,
      code: order.code,
      status: order.status,
      total: order.total,
      items: order.items.map(toOrderItemResponse),
      payment: paid
        ? {
            method: paid.method,
            paidAt: paid.createdAt,
            loyaltyPointsEarned: loyaltyPointsFor(paid.amount),
          }
        : null,
      refund: toRefundResponse(latest?.status === 'REFUNDED' ? latest : undefined),
      createdAt: order.createdAt,
    };
  }

  /** Staff status change (admin page, POST /orders/:id/transition). */
  async transition(orderId: string, nextStatus: OrderStatus) {
    return this.prisma.$transaction(async (tx) => {
      // orders.id is a UUID column: a malformed id would make Postgres fail the
      // query (500). No order can have it, so it is answered like a missing order.
      const order = UUID_PATTERN.test(orderId) ? await this.lockOrder(tx, orderId) : null;
      if (!order) this.orderNotFound(`Order ${orderId} not found`);
      return this.applyTransition(tx, order, nextStatus);
    });
  }

  /**
   * The customer cancels their own order (POST /orders/:code/cancel).
   * Same rules as the staff cancel: allowed from PENDING, PAYMENT_FAILED and
   * PAID (refund), refused with 409 INVALID_STATE_TRANSITION once the shop
   * has started (PREPARING and later) or the order is already cancelled.
   * Another user's code is 404, like an unknown one. Returns the order detail.
   */
  async cancelByCustomer(userId: string, code: string) {
    await this.prisma.$transaction(async (tx) => {
      const found = await tx.order.findUnique({ where: { code }, select: { id: true, userId: true } });
      if (!found || found.userId !== userId) this.orderNotFound('Order not found');
      const order = (await this.lockOrder(tx, found.id))!;
      await this.applyTransition(tx, order, 'CANCELLED');
    });
    return this.findByCode(userId, code);
  }

  /**
   * Locks the order row for the rest of the transaction, then reads it. A
   * customer cancel and a staff change (or a payment) on the same order run
   * one after the other, so a refund cannot race the barista's PREPARING.
   */
  private async lockOrder(tx: Prisma.TransactionClient, orderId: string) {
    await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    return tx.order.findUnique({ where: { id: orderId } });
  }

  private async applyTransition(
    tx: Prisma.TransactionClient,
    order: { id: string; userId: string; status: OrderStatus; promoCode: string | null },
    nextStatus: OrderStatus,
  ) {
    // A person may take only the non-payment edges (PDF §9.1). PAID, PENDING
    // and PAYMENT_FAILED are reached through POST /payments, which is the
    // only place that decrements stock and accrues loyalty points.
    assertManualTransition(order.status, nextStatus);

    if (nextStatus === 'CANCELLED') {
      if (order.status === 'PAID') {
        await this.undoPayment(tx, order.id, order.userId);
      }
      // The order took one use of its promotion code when it was created
      // (PromotionsService.applyToOrder); a cancelled order gives it back.
      if (order.promoCode) {
        await tx.promotion.updateMany({
          where: { code: order.promoCode, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        });
      }
    }

    return tx.order.update({
      where: { id: order.id },
      data: { status: nextStatus },
    });
  }

  private orderNotFound(message: string): never {
    throw new NotFoundException({
      statusCode: 404,
      error: 'Not Found',
      message,
      code: 'ORDER_NOT_FOUND',
    });
  }

  /**
   * Cancelling a PAID order gives back what the payment took, in the same
   * transaction: the ingredients it took (as recorded in order_ingredients, so
   * a recipe changed since then does not matter), the topping stock it
   * decremented and the loyalty points it accrued (with a REVERSAL row in
   * loyalty_transactions, so the history matches the balance). The successful
   * payment is marked REFUNDED with the refund time (the gateway is a mock).
   */
  private async undoPayment(tx: Prisma.TransactionClient, orderId: string, userId: string) {
    const taken = await tx.orderIngredient.findMany({
      where: { orderId },
      orderBy: { ingredientId: 'asc' },
    });
    for (const row of taken) {
      await tx.ingredient.update({
        where: { id: row.ingredientId },
        data: { stock: { increment: row.quantity } },
      });
    }
    // The rows stay as a record of what the order used; CANCELLED is final,
    // so they cannot be given back twice.

    const items = await tx.orderItem.findMany({ where: { orderId }, include: { toppings: true } });
    const usage = toppingUsage(
      items.map((item) => ({ qty: item.qty, toppingIds: item.toppings.map((t) => t.toppingId) })),
    );
    for (const [toppingId, portions] of usage) {
      await tx.topping.update({ where: { id: toppingId }, data: { stock: { increment: portions } } });
    }

    const paid = await tx.payment.findFirst({
      where: { orderId, status: 'SUCCESS' },
      orderBy: { createdAt: 'desc' },
    });
    if (!paid) return;

    const user = await tx.user.findUnique({ where: { id: userId }, select: { loyaltyPoints: true } });
    const points = Math.min(loyaltyPointsFor(paid.amount), user?.loyaltyPoints ?? 0);
    if (points > 0) {
      await tx.user.update({ where: { id: userId }, data: { loyaltyPoints: { decrement: points } } });
      await tx.loyaltyTransaction.create({
        data: { userId, orderId, type: LoyaltyTransactionType.REVERSAL, points: -points },
      });
    }
    await tx.payment.update({
      where: { id: paid.id },
      data: { status: 'REFUNDED', refundedAt: new Date() },
    });
  }
}