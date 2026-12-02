/**
 * PaymentsService — the payment transaction, including idempotency, stock
 * control, and loyalty accrual.
 *
 * Why it exists:
 * - One place where the payment flow is correct: idempotent (ADR 0004 D4),
 *   stock-safe under concurrency (ADR 0004 D1, Task 10c), and points-accurate
 *   (ADR 0004 D7). The transaction is the unit of correctness; partial success
 *   (charge without stock, stock without points) is not allowed.
 *
 * Flow:
 * 1. Require Idempotency-Key (400 IDEMPOTENCY_KEY_REQUIRED).
 * 2. Compute requestHash (payment-hash.ts).
 * 3. If a payment with (userId, idempotencyKey) exists:
 *    - same hash  -> return the stored response (replay, replayed: true)
 *    - diff hash  -> 409 IDEMPOTENCY_CONFLICT
 * 4. Otherwise, in one $transaction:
 *    - a PAYMENT_FAILED order is retried through PENDING (PDF §9.1), then
 *      assertTransition(PENDING, PAID | PAYMENT_FAILED)
 *    - on success: take each drink's recipe out of ingredient stock with a
 *      conditional UPDATE (inventory/recipe.ts) and record it in
 *      order_ingredients, decrement topping stock (one portion per cup, see
 *      topping-usage.ts), accrue loyalty (floor(total/1000)), update order,
 *      create Payment row. A missing ingredient or topping (or a drink with no
 *      recipe) fails the whole payment with 409 OUT_OF_STOCK, and the
 *      transaction rolls back, so nothing is decremented.
 *    - on failure: update order to PAYMENT_FAILED, create Payment row (FAILED),
 *      no stock change, no points.
 *
 * Known gap (Task 7):
 * - userId is a parameter; the controller sources it from req.user or a
 *   spoofable X-User-Id header. When JwtAuthGuard lands, the controller passes
 *   the token's subject and the header fallback is removed.
 *
 * Boundary:
 * - Depends on PrismaService (common/), assertTransition (orders feature),
 *   hashPaymentRequest (this feature). Throws Nest exceptions; the global
 *   filter formats them.
 */

import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { assertTransition } from '../orders/order-state-machine.js';
import { hashPaymentRequest } from './payment-hash.js';
import { LoyaltyTransactionType, PaymentMethod, PaymentStatus } from '../../generated/prisma/enums.js';
import { loyaltyPointsFor } from './loyalty.js';
import { toppingUsage } from '../orders/topping-usage.js';
import { ingredientUsage, type RecipeLine } from '../inventory/recipe.js';

type PaymentTransaction = Prisma.TransactionClient;
type PaymentOrder = Prisma.OrderGetPayload<{
  include: { items: { include: { toppings: true } } };
}>;

/**
 * What a replayed request answers: the outcome of that attempt. A payment that
 * succeeded and was later refunded (order cancelled) was still a PAID answer.
 */
function replayStatus(paymentStatus: PaymentStatus): 'PAID' | 'PAYMENT_FAILED' {
  return paymentStatus === PaymentStatus.FAILED ? 'PAYMENT_FAILED' : 'PAID';
}

export interface ProcessPaymentInput {
  userId: string;
  orderId: string;
  method: 'WALLET' | 'CARD';
  idempotencyKey?: string;
  mockMode?: 'success' | 'failure';
}

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) { }

  async processPayment(input: ProcessPaymentInput) {
    const { userId, orderId, method, idempotencyKey } = input;

    if (!idempotencyKey || idempotencyKey.trim() === '') {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Idempotency-Key header is required for payments',
        code: 'IDEMPOTENCY_KEY_REQUIRED',
      });
    }

    const requestHash = hashPaymentRequest({ orderId, method });

    // Idempotency: a row with (userId, idempotencyKey) means this request is a
    // replay or a conflict. The comparison must be on the hash of the SAME
    // inputs the service uses below (orderId, method), not on a stored value
    // that may be null or stale.
    const existingPayment = await this.prisma.payment.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey,
        },
      },
      include: {
        order: true,
      },
    });

    if (existingPayment) {
      const storedHash = existingPayment.requestHash ?? null;
      if (storedHash !== requestHash) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Idempotency key was previously used with a different request payload',
          code: 'IDEMPOTENCY_CONFLICT',
        });
      }

      // Replay: return the stored response of THIS attempt. It must not follow
      // the order's current status: after a failed attempt and a successful
      // retry, replaying the failed attempt's key still answers PAYMENT_FAILED.
      return {
        paymentId: existingPayment.id,
        orderId: existingPayment.orderId,
        status: replayStatus(existingPayment.status),
        method: existingPayment.method,
        amount: existingPayment.amount,
        replayed: true,
      };
    }

    const mockMode = input.mockMode ?? process.env.PAYMENT_MOCK_MODE ?? 'success';
    const isMockSuccess = mockMode !== 'failure';

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Lock the order row first: two payments of the same order (a double
        // click with two keys, or a replay racing the first request) run one
        // after the other, and the second one sees the status the first wrote.
        // Without the lock both could read PENDING and take the ingredients
        // twice. orderId is a UUID (CreatePaymentDto), so the cast cannot fail.
        await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;

        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: { items: { include: { toppings: true } } },
        });

        if (!order) {
          throw new NotFoundException({
            statusCode: 404,
            error: 'Not Found',
            message: `Order ${orderId} not found`,
            code: 'ORDER_NOT_FOUND',
          });
        }

        // Ownership check: order must belong to the caller (api-contract.md §9)
        if (order.userId !== userId) {
          throw new NotFoundException({
            statusCode: 404,
            error: 'Not Found',
            message: `Order ${orderId} not found`,
            code: 'ORDER_NOT_FOUND',
          });
        }

        // If the order is already in a terminal/paid state and this is a
        // replay that slipped past the outer check, treat it as a replay
        // rather than a transition. This covers the concurrent case where
        // another transaction committed between the outer findUnique and
        // this one.
        if (order.status === 'PAID') {
          const existing = await tx.payment.findUnique({
            where: { userId_idempotencyKey: { userId, idempotencyKey } },
          });
          if (existing && existing.requestHash === requestHash) {
            return {
              paymentId: existing.id,
              orderId: existing.orderId,
              status: 'PAID',
              method: existing.method,
              amount: existing.amount,
              replayed: true,
            };
          }
        }

        // A retry after a failed attempt goes back through PENDING, as in the
        // PDF §9.1 diagram: PAYMENT_FAILED -> PENDING -> PAID | PAYMENT_FAILED.
        // Both edges are checked, so a second failure is legal (not a 409).
        let currentStatus = order.status;
        if (currentStatus === 'PAYMENT_FAILED') {
          assertTransition(currentStatus, 'PENDING');
          currentStatus = 'PENDING';
        }

        const nextOrderStatus = isMockSuccess ? 'PAID' : 'PAYMENT_FAILED';
        assertTransition(currentStatus, nextOrderStatus);

        if (isMockSuccess) {
          await this.applySuccessfulPayment(tx, order, userId);
        }

        await tx.order.update({
          where: { id: orderId },
          data: { status: nextOrderStatus },
        });

        const payment = await tx.payment.create({
          data: {
            orderId,
            userId,
            idempotencyKey,
            requestHash,
            amount: order.total,
            method: method as PaymentMethod,
            status: isMockSuccess ? PaymentStatus.SUCCESS : PaymentStatus.FAILED,
          },
        });

        return {
          paymentId: payment.id,
          orderId: order.id,
          status: nextOrderStatus,
          method: payment.method,
          amount: payment.amount,
          replayed: false,
        };
      });
    } catch (err: any) {
      // Handle concurrent replay scenarios:
      // 1. P2002: Unique constraint violation on (userId, idempotencyKey) - the other
      //    transaction committed the Payment row first.
      // 2. OUT_OF_STOCK: both transactions tried to take the same order's
      //    ingredients concurrently and the second found the stock already gone.
      //    If a payment with the same idempotency key and hash already exists,
      //    this is a replay.
      const errorResponse =
        err instanceof ConflictException ? err.getResponse() : undefined;
      const isConcurrentReplay =
        err?.code === 'P2002' ||
        (err instanceof ConflictException &&
          typeof errorResponse === 'object' &&
          errorResponse !== null &&
          'code' in errorResponse &&
          errorResponse.code === 'OUT_OF_STOCK');

      if (isConcurrentReplay) {
        const existing = await this.prisma.payment.findUnique({
          where: { userId_idempotencyKey: { userId, idempotencyKey } },
          include: { order: true },
        });
        if (existing) {
          if (existing.requestHash !== requestHash) {
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              message: 'Idempotency key was previously used with a different request payload',
              code: 'IDEMPOTENCY_CONFLICT',
            });
          }
          return {
            paymentId: existing.id,
            orderId: existing.orderId,
            status: replayStatus(existing.status),
            method: existing.method,
            amount: existing.amount,
            replayed: true,
          };
        }
      }
      throw err;
    }
  }

  private async applySuccessfulPayment(
    tx: PaymentTransaction,
    order: PaymentOrder,
    userId: string,
  ) {
    const ingredientsNeeded = await this.calculateIngredientUsage(tx, order);
    await this.deductIngredientStock(tx, order.id, ingredientsNeeded);
    await this.deductToppingStock(tx, order);
    await this.awardLoyaltyPoints(tx, userId, order.id, order.total);
  }

  private async calculateIngredientUsage(
    tx: PaymentTransaction,
    order: PaymentOrder,
): Promise<Map<string, number>> {
    const productIds = [...new Set(order.items.map((item) => item.productId))];
    const recipes = await tx.recipeItem.findMany({
      where: { productId: { in: productIds } },
      select: {
        productId: true,
        ingredientId: true,
        amount: true,
        ingredient: { select: { unit: true } },
      },
    });

    const recipeByProduct = new Map<string, RecipeLine[]>();
    for (const row of recipes) {
      const lines = recipeByProduct.get(row.productId) ?? [];
      lines.push({ ingredientId: row.ingredientId, amount: row.amount, unit: row.ingredient.unit });
      recipeByProduct.set(row.productId, lines);
    }

    for (const item of order.items) {
      if (recipeByProduct.has(item.productId)) continue;

      const product = await tx.product.findUnique({ where: { id: item.productId } });
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `Product ${product?.name ?? item.productId} has no recipe and cannot be made`,
        code: 'OUT_OF_STOCK',
      });
    }

    // ingredientUsage sorts by id so concurrent payments lock ingredient rows consistently.
    return ingredientUsage(
      order.items.map((item) => ({
        size: item.size,
        qty: item.qty,
        recipe: recipeByProduct.get(item.productId)!,
      })),
    );
  }

  private async deductIngredientStock(
    tx: PaymentTransaction,
    orderId: string,
    ingredientsNeeded: ReadonlyMap<string, number>,
  ) {
    for (const [ingredientId, needed] of ingredientsNeeded) {
      // This conditional UPDATE decrements ingredient stock inside the payment transaction.
      const taken = await tx.ingredient.updateMany({
        where: { id: ingredientId, stock: { gte: needed } },
        data: { stock: { decrement: needed } },
      });
      if (taken.count === 0) {
        const ingredient = await tx.ingredient.findUnique({ where: { id: ingredientId } });
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: `Not enough ${ingredient?.name ?? ingredientId} in stock for this order`,
          code: 'OUT_OF_STOCK',
        });
      }
    }

    // Record exact deductions so cancellation can restore stock if recipes change later.
    await tx.orderIngredient.createMany({
      data: [...ingredientsNeeded].map(([ingredientId, quantity]) => ({
        orderId,
        ingredientId,
        quantity,
      })),
    });
  }

  private async deductToppingStock(tx: PaymentTransaction, order: PaymentOrder) {
    const usage = [
      ...toppingUsage(
        order.items.map((item) => ({
          qty: item.qty,
          toppingIds: item.toppings.map((topping) => topping.toppingId),
        })),
      ),
    ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

    for (const [toppingId, needed] of usage) {
      // This conditional UPDATE decrements topping stock inside the payment transaction.
      const taken = await tx.topping.updateMany({
        where: { id: toppingId, stock: { gte: needed } },
        data: { stock: { decrement: needed } },
      });
      if (taken.count === 0) {
        const topping = await tx.topping.findUnique({ where: { id: toppingId } });
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: `Topping ${topping?.name ?? toppingId} is out of stock`,
          code: 'OUT_OF_STOCK',
        });
      }
    }
  }

  private async awardLoyaltyPoints(
    tx: PaymentTransaction,
    userId: string,
    orderId: string,
    orderTotal: number,
  ) {
    const pointsEarned = loyaltyPointsFor(orderTotal);
    if (pointsEarned === 0) return;

    await tx.user.update({
      where: { id: userId },
      data: { loyaltyPoints: { increment: pointsEarned } },
    });
    await tx.loyaltyTransaction.create({
      data: {
        userId,
        orderId,
        type: LoyaltyTransactionType.EARN,
        points: pointsEarned,
      },
    });
  }
}