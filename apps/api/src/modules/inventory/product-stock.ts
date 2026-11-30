/**
 * product-stock — the `stock` and `recipe` that GET /products, GET /products/:id
 * and GET /cart send for a drink.
 *
 * - stock: the number of size S cups its recipe can still make from the current
 *   ingredient stock (recipe.ts, cupsAvailable).
 * - recipe: one line per ingredient with the amount for one size S cup and the
 *   ingredient's current stock. The web app uses it to simulate the whole cart
 *   (sizes and drinks that share an ingredient) and to stop the customer from
 *   asking for more cups than the ingredients can make. It is a preview only:
 *   the payment re-checks every ingredient with a conditional UPDATE.
 *
 * Services select `recipeItems: RECIPE_STOCK_SELECT` and pass the rows to
 * `stockFromRecipe` and `publicRecipe`, so every endpoint answers the same way.
 */
import { cupsAvailable, type IngredientUnitName } from './recipe.js';

/** Prisma `select` for a product's recipe with what is needed to count cups. */
export const RECIPE_STOCK_SELECT = {
  select: {
    ingredientId: true,
    amount: true,
    ingredient: { select: { name: true, unit: true, stock: true } },
  },
  orderBy: { ingredientId: 'asc' },
} as const;

export interface RecipeStockRow {
  ingredientId: string;
  amount: number;
  ingredient: { name: string; unit: IngredientUnitName; stock: number };
}

/** A recipe line as the public API sends it. Same shape as the admin recipe line. */
export interface PublicRecipeLine {
  ingredientId: string;
  name: string;
  unit: IngredientUnitName;
  /** Amount for one size S cup, in the ingredient's unit. */
  amount: number;
  /** Current stock of the ingredient, in the same unit. Never below 0. */
  ingredientStock: number;
}

/** What counting cups needs; the admin recipe rows carry more fields and fit too. */
type CupCountRow = Pick<RecipeStockRow, 'amount'> & { ingredient: Pick<RecipeStockRow['ingredient'], 'unit' | 'stock'> };

export function stockFromRecipe(rows: readonly CupCountRow[]): number {
  return cupsAvailable(
    rows.map((row) => ({ amount: row.amount, unit: row.ingredient.unit, stock: row.ingredient.stock })),
  );
}

export function publicRecipe(rows: readonly RecipeStockRow[]): PublicRecipeLine[] {
  return rows.map((row) => ({
    ingredientId: row.ingredientId,
    name: row.ingredient.name,
    unit: row.ingredient.unit,
    amount: row.amount,
    ingredientStock: Math.max(0, row.ingredient.stock),
  }));
}
