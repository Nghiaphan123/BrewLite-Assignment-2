/**
 * InventoryService — ingredients, goods receipts and drink recipes, for the admin page.
 *
 * Why it exists:
 * - Drinks are made from ingredients (recipe_items). The shop buys ingredients
 *   (goods receipts add to stock), the payment takes each cup's recipe out of
 *   stock (payments.service.ts), and the number of cups left on the menu is
 *   computed from the stock (product-stock.ts). This service is the admin side:
 *   list and create ingredients, record receipts, correct stock after a count,
 *   and read or replace a drink's recipe.
 *
 * Errors (ADR 0005 envelope):
 * - Unknown or malformed ingredient / product id: 404 INGREDIENT_NOT_FOUND / PRODUCT_NOT_FOUND.
 * - Duplicate ingredient name: 409 INGREDIENT_NAME_EXISTS.
 * - Recipe naming an unknown ingredient: 400 INGREDIENT_NOT_FOUND; the same
 *   ingredient twice: 400 DUPLICATE_RECIPE_INGREDIENT.
 */
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service.js';
import { IngredientUnit } from '../../generated/prisma/enums.js';
import { toAbsoluteImageUrl } from '../products/products.service.js';
import { stockFromRecipe } from './product-stock.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INGREDIENT_SELECT = {
  id: true,
  name: true,
  unit: true,
  stock: true,
  lowStockThreshold: true,
  _count: { select: { recipeItems: true } },
} as const;

type IngredientRow = {
  id: string;
  name: string;
  unit: IngredientUnit;
  stock: number;
  lowStockThreshold: number;
  _count: { recipeItems: number };
};

function toIngredientResponse(row: IngredientRow) {
  return {
    id: row.id,
    name: row.name,
    unit: row.unit,
    stock: row.stock,
    lowStockThreshold: row.lowStockThreshold,
    /** At or below the threshold: the admin page asks to restock. */
    lowStock: row.stock <= row.lowStockThreshold,
    /** Number of drinks whose recipe uses it. */
    usedInProducts: row._count.recipeItems,
  };
}

const ADMIN_PRODUCT_SELECT = {
  id: true,
  name: true,
  price: true,
  imageUrl: true,
  recipeItems: {
    orderBy: { ingredient: { name: 'asc' } },
    select: {
      amount: true,
      ingredient: { select: { id: true, name: true, unit: true, stock: true } },
    },
  },
} as const;

type AdminProductRow = {
  id: string;
  name: string;
  price: number;
  imageUrl: string;
  recipeItems: Array<{
    amount: number;
    ingredient: { id: string; name: string; unit: IngredientUnit; stock: number };
  }>;
};

function toAdminProductResponse(row: AdminProductRow) {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    imageUrl: toAbsoluteImageUrl(row.imageUrl),
    /** Size S cups the recipe can make from the current stock. */
    stock: stockFromRecipe(row.recipeItems),
    recipe: row.recipeItems.map((item) => ({
      ingredientId: item.ingredient.id,
      name: item.ingredient.name,
      unit: item.ingredient.unit,
      amount: item.amount,
      ingredientStock: item.ingredient.stock,
    })),
  };
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) { }

  // -------------------------------------------------- Ingredients
  async listIngredients() {
    const rows = await this.prisma.ingredient.findMany({
      orderBy: { name: 'asc' },
      select: INGREDIENT_SELECT,
    });
    return rows.map(toIngredientResponse);
  }

  async createIngredient(input: {
    name: string;
    unit: IngredientUnit;
    stock?: number;
    lowStockThreshold?: number;
  }) {
    const existing = await this.prisma.ingredient.findUnique({ where: { name: input.name } });
    if (existing) this.nameExists(input.name);

    try {
      const created = await this.prisma.ingredient.create({
        data: {
          name: input.name,
          unit: input.unit,
          stock: input.stock ?? 0,
          lowStockThreshold: input.lowStockThreshold ?? 0,
        },
        select: INGREDIENT_SELECT,
      });
      return toIngredientResponse(created);
    } catch (err: unknown) {
      // Two admins creating the same name at once: the unique index decides.
      if ((err as { code?: string })?.code === 'P2002') this.nameExists(input.name);
      throw err;
    }
  }

  /** Stock count (kiểm kê) and / or a new low-stock threshold. */
  async updateIngredient(id: string, input: { stock?: number; lowStockThreshold?: number }) {
    await this.findIngredientOr404(id);
    const updated = await this.prisma.ingredient.update({
      where: { id },
      data: { stock: input.stock, lowStockThreshold: input.lowStockThreshold },
      select: INGREDIENT_SELECT,
    });
    return toIngredientResponse(updated);
  }

  /**
   * A goods receipt: adds the quantity to stock and records who received what,
   * in one transaction. The increment is atomic, so a payment taking the same
   * ingredient at the same moment is never lost.
   */
  async receiveIngredient(
    id: string,
    adminId: string | undefined,
    input: { quantity: number; cost?: number; note?: string },
  ) {
    await this.findIngredientOr404(id);
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.ingredientReceipt.create({
        data: {
          ingredientId: id,
          quantity: input.quantity,
          cost: input.cost ?? 0,
          note: input.note || null,
          createdById: adminId ?? null,
        },
      });
      const ingredient = await tx.ingredient.update({
        where: { id },
        data: { stock: { increment: input.quantity } },
        select: INGREDIENT_SELECT,
      });
      return {
        receipt: {
          id: receipt.id,
          ingredientId: receipt.ingredientId,
          quantity: receipt.quantity,
          cost: receipt.cost,
          note: receipt.note,
          createdAt: receipt.createdAt,
        },
        ingredient: toIngredientResponse(ingredient),
      };
    });
  }

  /** The latest goods receipts, newest first. */
  async listReceipts(limit = 100) {
    const rows = await this.prisma.ingredientReceipt.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        ingredient: { select: { id: true, name: true, unit: true } },
        createdBy: { select: { name: true, email: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      ingredientId: row.ingredient.id,
      ingredientName: row.ingredient.name,
      unit: row.ingredient.unit,
      quantity: row.quantity,
      cost: row.cost,
      note: row.note,
      createdBy: row.createdBy?.name ?? row.createdBy?.email ?? null,
      createdAt: row.createdAt,
    }));
  }

  // -------------------------------------------------- Drinks and recipes
  async listProducts() {
    const rows = await this.prisma.product.findMany({
      orderBy: { name: 'asc' },
      select: ADMIN_PRODUCT_SELECT,
    });
    return rows.map(toAdminProductResponse);
  }

  /** Replaces the whole recipe of a drink. Paid orders keep what they took (order_ingredients). */
  async replaceRecipe(productId: string, items: Array<{ ingredientId: string; amount: number }>) {
    const product = UUID_PATTERN.test(productId)
      ? await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } })
      : null;
    if (!product) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Product not found',
        code: 'PRODUCT_NOT_FOUND',
      });
    }

    const ids = items.map((item) => item.ingredientId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'An ingredient appears twice in the recipe',
        code: 'DUPLICATE_RECIPE_INGREDIENT',
      });
    }
    const found = await this.prisma.ingredient.findMany({ where: { id: { in: ids } }, select: { id: true } });
    const foundIds = new Set(found.map((row) => row.id));
    const missing = ids.find((id) => !foundIds.has(id));
    if (missing) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: `Ingredient ${missing} not found`,
        code: 'INGREDIENT_NOT_FOUND',
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.recipeItem.deleteMany({ where: { productId } });
      await tx.recipeItem.createMany({
        data: items.map((item) => ({ productId, ingredientId: item.ingredientId, amount: item.amount })),
      });
      return tx.product.findUniqueOrThrow({ where: { id: productId }, select: ADMIN_PRODUCT_SELECT });
    });
    return toAdminProductResponse(updated);
  }

  // -------------------------------------------------- Helpers
  private async findIngredientOr404(id: string) {
    const ingredient = UUID_PATTERN.test(id)
      ? await this.prisma.ingredient.findUnique({ where: { id }, select: { id: true } })
      : null;
    if (!ingredient) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Ingredient not found',
        code: 'INGREDIENT_NOT_FOUND',
      });
    }
    return ingredient;
  }

  private nameExists(name: string): never {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      message: `Ingredient ${name} already exists`,
      code: 'INGREDIENT_NAME_EXISTS',
    });
  }
}
