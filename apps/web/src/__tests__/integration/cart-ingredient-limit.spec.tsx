import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CartPage from '@/app/cart/page';
import { useCartStore } from '@/store/cart.store';
import { useAuthStore } from '@/store/auth.store';
import type { Product } from '@/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/cart',
}));

// 100 g cà phê: đủ 5 ly size S (18 g), 4 ly size M (23 g), 3 ly size L (27 g).
const americano = (coffeeStock: number): Product => ({
  id: 'americano',
  name: 'Americano',
  price: 35000,
  imageUrl: '',
  stock: Math.floor(coffeeStock / 18),
  recipe: [
    { ingredientId: 'coffee', name: 'Cà phê Arabica', unit: 'GRAM', amount: 18, ingredientStock: coffeeStock },
    { ingredientId: 'cup', name: 'Ly nhựa', unit: 'PIECE', amount: 1, ingredientStock: 500 },
  ],
});

/** GET /products trả số liệu mới nhất cho các món trong giỏ. */
function mockProducts(products: Product[]) {
  return vi.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ items: products, total: products.length }),
  } as Response);
}

describe('Giỏ hàng: giả lập trừ nguyên liệu', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useCartStore.getState().clearCart();
    useAuthStore.setState({ token: 'token', user: null });
  });

  it('gõ số lượng lớn hơn số nguyên liệu cho phép thì tự kẹp lại và báo lý do', async () => {
    mockProducts([americano(100)]);
    useCartStore.getState().addItem(americano(100), 'M', [], 1);
    const item = useCartStore.getState().items[0];
    render(<CartPage />);

    const input = screen.getByTestId(`qty-input-${item.cartItemId}`);
    fireEvent.change(input, { target: { value: '160' } });
    fireEvent.blur(input);

    await waitFor(() => expect(useCartStore.getState().items[0].qty).toBe(4));
    expect(screen.getByTestId(`stock-cap-${item.cartItemId}`)).toHaveTextContent(
      'Chỉ còn đủ Cà phê Arabica cho 4 ly size M.',
    );
    expect(screen.getByRole('button', { name: 'Tăng số lượng' })).toBeDisabled();
    expect(screen.getByTestId('proceed-checkout-btn')).toBeEnabled();
  });

  it('kho giảm sau khi thêm món: tải lại tồn kho, báo vượt và khoá nút thanh toán', async () => {
    // Lúc thêm món kho còn nhiều; GET /products bây giờ chỉ còn 50 g (2 ly size M).
    useCartStore.getState().addItem(americano(2000), 'M', [], 5);
    const item = useCartStore.getState().items[0];
    mockProducts([americano(50)]);
    render(<CartPage />);

    expect(await screen.findByTestId(`stock-warning-${item.cartItemId}`)).toHaveTextContent(
      'Chỉ còn đủ Cà phê Arabica cho 2 ly size M. Vui lòng giảm số lượng.',
    );
    expect(screen.getByTestId('cart-over-limit')).toBeInTheDocument();
    expect(screen.getByTestId('proceed-checkout-btn')).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }));
    await waitFor(() => expect(screen.getByTestId('proceed-checkout-btn')).toBeEnabled());
  });

  it('size lớn dùng nhiều nguyên liệu hơn: hai dòng cùng món chia nhau phần cà phê', async () => {
    mockProducts([americano(100)]);
    useCartStore.getState().addItem(americano(100), 'S', [], 2); // 36 g
    useCartStore.getState().addItem(americano(100), 'L', [], 1); // 27 g, còn 37 g
    render(<CartPage />);

    const large = useCartStore.getState().items.find((i) => i.size === 'L')!;
    // 37 g còn lại chỉ đủ thêm 1 ly L (27 g): dòng L tối đa 2 ly.
    const input = screen.getByTestId(`qty-input-${large.cartItemId}`);
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(useCartStore.getState().items.find((i) => i.size === 'L')!.qty).toBe(2),
    );
  });

  it('không bao giờ cho một dòng vượt 99 ly, kể cả khi kho còn nhiều', async () => {
    mockProducts([americano(1_000_000)]);
    useCartStore.getState().addItem(americano(1_000_000), 'S', [], 1);
    const item = useCartStore.getState().items[0];
    render(<CartPage />);

    const input = screen.getByTestId(`qty-input-${item.cartItemId}`);
    fireEvent.change(input, { target: { value: '160' } });
    fireEvent.blur(input);

    await waitFor(() => expect(useCartStore.getState().items[0].qty).toBe(99));
    expect(screen.getByTestId(`stock-cap-${item.cartItemId}`)).toHaveTextContent('Mỗi món tối đa 99 ly.');
  });
});
