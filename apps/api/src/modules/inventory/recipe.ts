/**
 * recipe — how many ingredients a drink uses, and how many cups the stock can still make.
 *
 * Why it exists:
 * - A drink has no stock of its own. It is made from ingredients (recipe_items):
 *   for example one "Cà phê sữa" size S = 20 g ground coffee + 30 ml condensed
 *   milk + 1 plastic cup. The payment takes these amounts out of ingredient
 *   stock, the menu shows how many cups are left, and cancelling a paid order
 *   gives the amounts back. All three need the same arithmetic, so it lives here.
 *
 * Rules:
 * - A recipe amount is for one size S cup, like Product.price is the size S price.
 * - Size M uses 125 % and size L 150 % of an amount counted in grams or
 *   millilitres, rounded up to a whole unit. An amount counted in pieces (a cup,
 *   a lid, an egg) does not change with the size.
 * - The same ingredient on several lines (or in several drinks) is added up, so
 *   the stock check covers the whole order.
 * - A drink without a recipe cannot be made: 0 cups available.
 *
 * Pure functions: no I/O, unit-tested in recipe.spec.ts.
 */

export type IngredientUnitName = 'GRAM' | 'MILLILITER' | 'PIECE';
export type CupSize = 'S' | 'M' | 'L';

/** Share of the size S amount that sizes M and L use (grams and millilitres only). */
export const SIZE_AMOUNT_PERCENT: Readonly<Record<CupSize, number>> = {
  S: 100,
  M: 125,
  L: 150,
};

export interface RecipeLine {
  ingredientId: string;
  /** Amount for one size S cup, in the ingredient's unit. */
  amount: number;
  unit: IngredientUnitName;
}

/** Amount of one ingredient that one cup of the given size uses. */
export function amountPerCup(amount: number, unit: IngredientUnitName, size: CupSize): number {
  if (unit === 'PIECE') return amount;
  return Math.ceil((amount * SIZE_AMOUNT_PERCENT[size]) / 100);
}

export interface UsageLine {
  size: CupSize;
  qty: number;
  recipe: readonly RecipeLine[];
}

/**
 * Amount needed per ingredient id for a whole order.
 *
 * The map is sorted by ingredient id. The payment decrements the rows in this
 * order, so two payments that need the same ingredients lock the rows in the
 * same order and cannot deadlock each other.
 */
export function ingredientUsage(lines: readonly UsageLine[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const line of lines) {
    for (const item of line.recipe) {
      const needed = amountPerCup(item.amount, item.unit, line.size) * line.qty;
      usage.set(item.ingredientId, (usage.get(item.ingredientId) ?? 0) + needed);
    }
  }
  return new Map([...usage].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export interface Shortage {
  id: string;
  needed: number;
  available: number;
}

/**
 * What an order needs but the stock cannot cover, in the order of `needed`.
 * An id missing from `stock` counts as 0 available. Used before an order is
 * created (POST /orders refuses it); the payment still re-checks with a
 * conditional UPDATE, because nothing is reserved in between.
 */
export function findShortages(
  needed: ReadonlyMap<string, number>,
  stock: ReadonlyMap<string, number>,
): Shortage[] {
  const shortages: Shortage[] = [];
  for (const [id, amount] of needed) {
    const available = Math.max(0, stock.get(id) ?? 0);
    if (amount > available) shortages.push({ id, needed: amount, available });
  }
  return shortages;
}

export interface StockedRecipeLine {
  amount: number;
  unit: IngredientUnitName;
  /** Current stock of the ingredient, in its unit. */
  stock: number;
}

/**
 * How many cups of one drink the current stock can make, counting only this
 * drink (other drinks may share the same ingredients). Size S by default, which
 * is the most cups; the payment still checks the real size.
 */
export function cupsAvailable(recipe: readonly StockedRecipeLine[], size: CupSize = 'S'): number {
  if (recipe.length === 0) return 0;
  let cups = Number.POSITIVE_INFINITY;
  for (const item of recipe) {
    const perCup = amountPerCup(item.amount, item.unit, size);
    cups = Math.min(cups, Math.floor(Math.max(0, item.stock) / perCup));
  }
  return cups;
}
