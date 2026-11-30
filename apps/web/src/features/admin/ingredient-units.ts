import type { IngredientUnit } from '@/types';

/** Ký hiệu đơn vị hiển thị cạnh số lượng. */
export const UNIT_SHORT: Record<IngredientUnit, string> = {
  GRAM: 'g',
  MILLILITER: 'ml',
  PIECE: 'cái',
};

/** Tên đầy đủ, dùng trong ô chọn đơn vị khi thêm nguyên liệu. */
export const UNIT_LABEL: Record<IngredientUnit, string> = {
  GRAM: 'Gam (g)',
  MILLILITER: 'Mililit (ml)',
  PIECE: 'Cái / quả / hộp',
};

export const INGREDIENT_UNITS: readonly IngredientUnit[] = ['GRAM', 'MILLILITER', 'PIECE'];

/** Lượng lớn nhất admin được nhập, giống `MAX_INGREDIENT_AMOUNT` của API. */
export const MAX_INGREDIENT_AMOUNT = 10_000_000;

/** Lượng cho một ly lớn nhất trong công thức, giống `@Max(10000)` của API. */
export const MAX_RECIPE_AMOUNT = 10_000;

/** "1.250 g", "3 cái". */
export function formatAmount(amount: number, unit: IngredientUnit): string {
  return `${amount.toLocaleString('vi-VN')} ${UNIT_SHORT[unit]}`;
}

/**
 * Lượng size M và L so với size S, giống `SIZE_AMOUNT_PERCENT` của API
 * (apps/api/src/modules/inventory/recipe.ts). Nguyên liệu đếm theo cái không đổi theo size.
 */
export const SIZE_AMOUNT_PERCENT = { S: 100, M: 125, L: 150 } as const;

export function amountForSize(amount: number, unit: IngredientUnit, size: keyof typeof SIZE_AMOUNT_PERCENT): number {
  if (unit === 'PIECE') return amount;
  return Math.ceil((amount * SIZE_AMOUNT_PERCENT[size]) / 100);
}

/** Giữ số nguyên trong khoảng 0..max; ô trống hoặc chữ thành 0. */
export function clampInt(value: number, max: number): number {
  return Math.min(max, Math.max(0, Math.trunc(value) || 0));
}
