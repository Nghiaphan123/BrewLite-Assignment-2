import { describe, expect, it } from 'vitest';
import { amountPerCup, cupsAvailable, findShortages, ingredientUsage } from './recipe.js';

describe('amountPerCup', () => {
  it('uses the recipe amount for size S', () => {
    expect(amountPerCup(20, 'GRAM', 'S')).toBe(20);
  });

  it('uses 125 % for M and 150 % for L, rounded up to a whole unit', () => {
    expect(amountPerCup(20, 'GRAM', 'M')).toBe(25);
    expect(amountPerCup(20, 'GRAM', 'L')).toBe(30);
    // 30 ml x 1.25 = 37.5 ml -> 38 ml
    expect(amountPerCup(30, 'MILLILITER', 'M')).toBe(38);
  });

  it('does not scale an amount counted in pieces', () => {
    expect(amountPerCup(1, 'PIECE', 'S')).toBe(1);
    expect(amountPerCup(1, 'PIECE', 'L')).toBe(1);
  });
});

describe('ingredientUsage', () => {
  const coffee = { ingredientId: 'b-coffee', amount: 20, unit: 'GRAM' as const };
  const milk = { ingredientId: 'c-milk', amount: 30, unit: 'MILLILITER' as const };
  const cup = { ingredientId: 'a-cup', amount: 1, unit: 'PIECE' as const };

  it('multiplies the per-cup amount by the quantity', () => {
    const usage = ingredientUsage([{ size: 'S', qty: 3, recipe: [coffee, cup] }]);
    expect(usage.get('b-coffee')).toBe(60);
    expect(usage.get('a-cup')).toBe(3);
  });

  it('adds up an ingredient shared by several lines and drinks', () => {
    const usage = ingredientUsage([
      { size: 'S', qty: 1, recipe: [coffee, milk, cup] },
      { size: 'L', qty: 2, recipe: [coffee, cup] },
    ]);
    expect(usage.get('b-coffee')).toBe(20 + 30 * 2);
    expect(usage.get('c-milk')).toBe(30);
    expect(usage.get('a-cup')).toBe(3);
  });

  it('returns the ingredients sorted by id, so payments lock rows in the same order', () => {
    const usage = ingredientUsage([{ size: 'S', qty: 1, recipe: [milk, coffee, cup] }]);
    expect([...usage.keys()]).toEqual(['a-cup', 'b-coffee', 'c-milk']);
  });

  it('is empty for an order of drinks without a recipe', () => {
    expect(ingredientUsage([{ size: 'M', qty: 2, recipe: [] }]).size).toBe(0);
  });
});

describe('findShortages', () => {
  it('lists only what the stock cannot cover, with needed and available', () => {
    const needed = new Map([
      ['coffee', 50],
      ['milk', 60],
      ['cup', 2],
    ]);
    const stock = new Map([
      ['coffee', 25],
      ['milk', 1000],
      ['cup', 2],
    ]);
    expect(findShortages(needed, stock)).toEqual([{ id: 'coffee', needed: 50, available: 25 }]);
  });

  it('enough stock, to the unit: no shortage', () => {
    expect(findShortages(new Map([['coffee', 25]]), new Map([['coffee', 25]]))).toEqual([]);
  });

  it('an unknown id counts as 0 available', () => {
    expect(findShortages(new Map([['ghost', 1]]), new Map())).toEqual([{ id: 'ghost', needed: 1, available: 0 }]);
  });
});

describe('cupsAvailable', () => {
  it('is limited by the scarcest ingredient', () => {
    const recipe = [
      { amount: 20, unit: 'GRAM' as const, stock: 1000 }, // 50 cups
      { amount: 30, unit: 'MILLILITER' as const, stock: 300 }, // 10 cups
      { amount: 1, unit: 'PIECE' as const, stock: 40 }, // 40 cups
    ];
    expect(cupsAvailable(recipe)).toBe(10);
  });

  it('counts fewer cups for a larger size', () => {
    const recipe = [{ amount: 20, unit: 'GRAM' as const, stock: 100 }];
    expect(cupsAvailable(recipe, 'S')).toBe(5);
    expect(cupsAvailable(recipe, 'L')).toBe(3); // 30 g per cup
  });

  it('is 0 when one ingredient is short of a single cup', () => {
    const recipe = [
      { amount: 20, unit: 'GRAM' as const, stock: 1000 },
      { amount: 1, unit: 'PIECE' as const, stock: 0 },
    ];
    expect(cupsAvailable(recipe)).toBe(0);
  });

  it('is 0 for a drink without a recipe', () => {
    expect(cupsAvailable([])).toBe(0);
  });
});
