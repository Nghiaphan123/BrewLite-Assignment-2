import { describe, expect, it } from 'vitest';
import {
  amountPerCup,
  clampQty,
  ingredientUsage,
  limitMessage,
  lineLimit,
  remainingToAdd,
} from '@/features/product/ingredients';
import type { CartItem, Product, RecipeLine, SizeOption, Topping } from '@/types';

// Công thức Americano giống dữ liệu seed: 18 g cà phê, 1 ly nhựa, 150 g đá cho một ly size S.
const coffee = (stock: number): RecipeLine => ({
  ingredientId: 'coffee', name: 'Cà phê Arabica', unit: 'GRAM', amount: 18, ingredientStock: stock,
});
const cup = (stock: number): RecipeLine => ({
  ingredientId: 'cup', name: 'Ly nhựa', unit: 'PIECE', amount: 1, ingredientStock: stock,
});
const ice = (stock: number): RecipeLine => ({
  ingredientId: 'ice', name: 'Đá viên', unit: 'GRAM', amount: 150, ingredientStock: stock,
});

const americano = (coffeeStock = 2931): Product => ({
  id: 'americano', name: 'Americano', price: 35000, imageUrl: '',
  stock: Math.floor(coffeeStock / 18),
  recipe: [coffee(coffeeStock), cup(495), ice(48986)],
});
const bacXiu = (coffeeStock = 2931): Product => ({
  id: 'bac-xiu', name: 'Bạc xỉu', price: 32000, imageUrl: '',
  recipe: [coffee(coffeeStock), cup(495)],
});

const line = (product: Product, size: SizeOption, qty: number, toppings: Topping[] = []): CartItem => ({
  cartItemId: `${product.id}__${size}__${toppings.map((t) => t.id).join(',')}`,
  product, size, qty, toppings, unitPrice: product.price, lineTotal: product.price * qty,
});

describe('giả lập trừ nguyên liệu cho cả giỏ', () => {
  it('lượng cho một ly theo size giống backend: M 125 %, L 150 %, làm tròn lên; đồ đếm theo cái không đổi', () => {
    expect(amountPerCup(18, 'GRAM', 'S')).toBe(18);
    expect(amountPerCup(18, 'GRAM', 'M')).toBe(23);
    expect(amountPerCup(18, 'GRAM', 'L')).toBe(27);
    expect(amountPerCup(1, 'PIECE', 'L')).toBe(1);
  });

  it('cộng dồn nguyên liệu của mọi dòng, khác size và khác món', () => {
    const usage = ingredientUsage([line(americano(), 'M', 2), line(bacXiu(), 'L', 1)]);
    expect(usage.get('coffee')).toBe(2 * 23 + 27);
    expect(usage.get('cup')).toBe(3);
  });

  it('2 931 g cà phê: menu báo 162 ly size S nhưng chỉ pha được 127 ly size M', () => {
    const product = americano();
    expect(product.stock).toBe(162);
    expect(lineLimit(product, 'S', [], [], 'x').max).toBe(99); // 162 ly nhưng mỗi dòng tối đa 99
    expect(remainingToAdd(product, 'M', [], [], 'americano__M__').max).toBe(99);
    // Giỏ đã có 99 ly M (99 × 23 = 2 277 g): còn 654 g, đủ 24 ly L (27 g/ly).
    const items = [line(product, 'M', 99)];
    expect(remainingToAdd(product, 'L', [], items, 'americano__L__').max).toBe(24);
  });

  it('dòng đang có quá số ly nguyên liệu cho phép thì giới hạn nhỏ hơn số lượng hiện tại', () => {
    const product = americano(100); // 100 g: 4 ly M (23 g)
    const item = line(product, 'M', 10);
    const limit = lineLimit(product, 'M', [], [item], item.cartItemId);
    expect(limit).toEqual({ max: 4, reason: 'ingredient', limitedBy: 'Cà phê Arabica' });
    expect(limitMessage(limit, 'M')).toBe('Chỉ còn đủ Cà phê Arabica cho 4 ly size M.');
  });

  it('nguyên liệu dùng chung: món khác trong giỏ làm giảm số ly của món này', () => {
    const items = [line(bacXiu(54), 'S', 2)]; // 2 × 18 = 36 g, còn 18 g
    expect(remainingToAdd(americano(54), 'S', [], items, 'americano__S__').max).toBe(1);
    expect(remainingToAdd(americano(54), 'M', [], items, 'americano__M__').max).toBe(0);
  });

  it('món chưa có công thức thì không pha được', () => {
    const product: Product = { id: 'moi', name: 'Món mới', price: 30000, imageUrl: '', recipe: [] };
    expect(lineLimit(product, 'S', [], [], 'x')).toEqual({ max: 0, reason: 'no-recipe' });
    expect(limitMessage({ max: 0, reason: 'no-recipe' }, 'S')).toBe('Món này tạm hết hàng.');
  });

  it('topping còn ít hơn nguyên liệu thì topping quyết định', () => {
    const pearl: Topping = { id: 'pearl', name: 'Trân châu đen', price: 5000, stock: 3 };
    const limit = lineLimit(americano(), 'S', [pearl], [], 'x');
    expect(limit).toEqual({ max: 3, reason: 'topping', limitedBy: 'Trân châu đen' });
  });

  it('không bao giờ vượt 99 ly một dòng, giống API', () => {
    const big = americano(1_000_000);
    expect(lineLimit(big, 'S', [], [], 'x')).toEqual({ max: 99, reason: 'max-line' });
    expect(limitMessage({ max: 99, reason: 'max-line' }, 'S')).toBe('Mỗi món tối đa 99 ly.');
  });

  it('dữ liệu cũ chưa có công thức: quay về so số ly size S như trước', () => {
    const legacy: Product = { id: 'old', name: 'Latte', price: 40000, imageUrl: '', stock: 5 };
    const items = [line(legacy, 'S', 2)];
    expect(remainingToAdd(legacy, 'M', [], items, 'old__M__').max).toBe(3);
  });

  it('kẹp số lượng khách gõ vào khoảng 1..max', () => {
    expect(clampQty(160, 127)).toBe(127);
    expect(clampQty(0, 10)).toBe(1);
    expect(clampQty(Number.NaN, 10)).toBe(1);
    expect(clampQty(5, 0)).toBe(1);
  });
});
