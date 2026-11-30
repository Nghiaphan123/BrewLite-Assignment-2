/**
 * Giả lập trừ nguyên liệu cho cả giỏ hàng, ngay trong trình duyệt.
 *
 * API gửi kèm mỗi món `recipe`: lượng từng nguyên liệu cho MỘT ly size S và tồn kho hiện tại
 * của nguyên liệu đó (GET /products, GET /products/:id, GET /cart). Từ đó web tính được:
 * - mỗi dòng trong giỏ còn tăng được tới bao nhiêu ly,
 * - nguyên liệu nào đang không đủ cho số ly trong giỏ.
 *
 * Quy tắc giống hệt backend (apps/api/src/modules/inventory/recipe.ts):
 * - size M dùng 125 %, size L 150 % lượng gam/ml của size S, làm tròn lên;
 *   nguyên liệu đếm theo cái (ly, nắp) không đổi theo size;
 * - cùng một nguyên liệu ở nhiều dòng (khác size, khác món) thì cộng dồn;
 * - mỗi ly dùng 1 phần của mỗi topping đã chọn;
 * - món chưa có công thức thì không pha được.
 *
 * Đây chỉ là xem trước: tồn kho có thể đổi sau lúc tải trang. Bước thanh toán (POST /payments)
 * mới kiểm tra và trừ kho thật, thiếu thì trả 409 OUT_OF_STOCK.
 */
import type { CartItem, IngredientUnit, Product, RecipeLine, SizeOption, Topping } from '@/types';

/** Giới hạn số lượng một dòng giỏ hàng, giống API (`PUT /cart`, `POST /orders`). */
export const MAX_LINE_QTY = 99;

export const SIZE_AMOUNT_PERCENT: Readonly<Record<SizeOption, number>> = { S: 100, M: 125, L: 150 };

/** Lượng một nguyên liệu mà một ly của size này dùng. */
export function amountPerCup(amount: number, unit: IngredientUnit, size: SizeOption): number {
  if (unit === 'PIECE') return amount;
  return Math.ceil((amount * SIZE_AMOUNT_PERCENT[size]) / 100);
}

type StockProduct = Pick<Product, 'id' | 'stock' | 'recipe'>;
type Line = Pick<CartItem, 'cartItemId' | 'size' | 'qty' | 'toppings'> & { product: StockProduct };

export interface IngredientInfo {
  name: string;
  unit: IngredientUnit;
  stock: number;
}

/**
 * Tồn kho từng nguyên liệu theo dữ liệu web đang có.
 * Một nguyên liệu có thể nằm trong công thức của nhiều món tải ở các lúc khác nhau;
 * lấy số nhỏ nhất để không hứa với khách nhiều hơn kho thật.
 */
export function ingredientStock(products: readonly StockProduct[]): Map<string, IngredientInfo> {
  const stock = new Map<string, IngredientInfo>();
  for (const product of products) {
    for (const line of product.recipe ?? []) {
      const known = stock.get(line.ingredientId);
      const value = Math.max(0, line.ingredientStock);
      if (!known || value < known.stock) {
        stock.set(line.ingredientId, { name: line.name, unit: line.unit, stock: value });
      }
    }
  }
  return stock;
}

/** Tổng lượng mỗi nguyên liệu mà các dòng này cần. */
export function ingredientUsage(lines: readonly Line[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const line of lines) {
    for (const item of line.product.recipe ?? []) {
      const needed = amountPerCup(item.amount, item.unit, line.size) * line.qty;
      usage.set(item.ingredientId, (usage.get(item.ingredientId) ?? 0) + needed);
    }
  }
  return usage;
}

function toppingPortions(toppingId: string, lines: readonly Line[]): number {
  return lines.reduce((sum, line) => (line.toppings.some((t) => t.id === toppingId) ? sum + line.qty : sum), 0);
}

export interface LineLimit {
  /** Số ly tối đa dòng này được có (đã tính các dòng khác trong giỏ). */
  max: number;
  /** Lý do giới hạn, để hiện cho khách. */
  reason: 'none' | 'max-line' | 'no-recipe' | 'ingredient' | 'topping' | 'stock';
  /** Tên nguyên liệu hoặc topping hết trước, nếu có. */
  limitedBy?: string;
}

/**
 * Một dòng (món + size + topping) được có tối đa bao nhiêu ly, khi các dòng còn lại của giỏ
 * đã lấy phần nguyên liệu và topping của chúng. `cartItemId` là mã của chính dòng này
 * (dòng đó không bị tính vào phần "các dòng khác").
 */
export function lineLimit(
  product: StockProduct,
  size: SizeOption,
  toppings: readonly Pick<Topping, 'id' | 'name' | 'stock'>[],
  items: readonly Line[],
  cartItemId: string,
): LineLimit {
  const others = items.filter((item) => item.cartItemId !== cartItemId);
  let result: LineLimit = { max: MAX_LINE_QTY, reason: 'max-line' };
  const lower = (max: number, reason: LineLimit['reason'], limitedBy?: string) => {
    if (max < result.max) result = { max, reason, limitedBy };
  };

  if (product.recipe) {
    if (product.recipe.length === 0) return { max: 0, reason: 'no-recipe' };
    const stock = ingredientStock([product, ...others.map((item) => item.product)]);
    const used = ingredientUsage(others);
    for (const line of product.recipe) {
      const perCup = amountPerCup(line.amount, line.unit, size);
      const left = (stock.get(line.ingredientId)?.stock ?? 0) - (used.get(line.ingredientId) ?? 0);
      lower(Math.floor(Math.max(0, left) / perCup), 'ingredient', line.name);
    }
  } else if (typeof product.stock === 'number') {
    // Dữ liệu cũ chưa có công thức: chỉ so số ly size S như trước.
    const sameDrink = others.reduce((sum, item) => (item.product.id === product.id ? sum + item.qty : sum), 0);
    lower(Math.max(0, product.stock - sameDrink), 'stock');
  }

  for (const topping of toppings) {
    if (typeof topping.stock === 'number') {
      lower(Math.max(0, topping.stock - toppingPortions(topping.id, others)), 'topping', topping.name);
    }
  }

  return result.max >= MAX_LINE_QTY ? { max: MAX_LINE_QTY, reason: 'max-line' } : { ...result, max: Math.max(0, result.max) };
}

/** Còn thêm được bao nhiêu ly của cấu hình này vào giỏ (dòng cùng cấu hình đã có thì trừ đi). */
export function remainingToAdd(
  product: StockProduct,
  size: SizeOption,
  toppings: readonly Pick<Topping, 'id' | 'name' | 'stock'>[],
  items: readonly Line[],
  cartItemId: string,
): LineLimit {
  const limit = lineLimit(product, size, toppings, items, cartItemId);
  const inCart = items.find((item) => item.cartItemId === cartItemId)?.qty ?? 0;
  return { ...limit, max: Math.max(0, limit.max - inCart) };
}

/** Câu thông báo cho khách khi một dòng chạm giới hạn. */
export function limitMessage(limit: LineLimit, size: SizeOption): string {
  if (limit.max === 0 && limit.reason === 'no-recipe') return 'Món này tạm hết hàng.';
  switch (limit.reason) {
    case 'ingredient':
      return limit.max === 0
        ? `Hết hàng: không còn đủ ${limit.limitedBy} cho ly size ${size}.`
        : `Chỉ còn đủ ${limit.limitedBy} cho ${limit.max} ly size ${size}.`;
    case 'topping':
      return limit.max === 0
        ? `Topping ${limit.limitedBy} đã hết.`
        : `Topping ${limit.limitedBy} chỉ còn đủ cho ${limit.max} ly.`;
    case 'stock':
      return limit.max === 0 ? 'Món này đã hết hàng.' : `Chỉ còn ${limit.max} ly.`;
    case 'max-line':
      return `Mỗi món tối đa ${MAX_LINE_QTY} ly.`;
    default:
      return '';
  }
}

/** Kẹp số lượng khách gõ vào khoảng 1..max (max = 0 thì giữ 1 để vẫn còn dòng, cảnh báo sẽ hiện). */
export function clampQty(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(Math.floor(value), Math.max(1, max)));
}

export type { RecipeLine };
