/**
 * product-stock — the `stock` that GET /products, GET /products/:id, GET /cart
 * and the admin page show for a drink: the number of size S cups its recipe can
 * still make from the current ingredient stock (recipe.ts, cupsAvailable).
 *
 * Services select `recipeItems: RECIPE_STOCK_SELECT` and pass the rows to
 * `stockFromRecipe`, so every endpoint computes the number the same way.
 */
import { cupsAvailable, type IngredientUnitName } from './recipe.js';

/** Prisma `select` for a product's recipe with what is needed to count cups. */
export const RECIPE_STOCK_SELECT = {
  select: {
    amount: true,
    ingredient: { select: { unit: true, stock: true } },
  },
} as const;

export interface RecipeStockRow {
  amount: number;
  ingredient: { unit: IngredientUnitName; stock: number };
}

export function stockFromRecipe(rows: readonly RecipeStockRow[]): number {
  return cupsAvailable(
    rows.map((row) => ({ amount: row.amount, unit: row.ingredient.unit, stock: row.ingredient.stock })),
  );
}
