import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RecipeTable } from '@/features/admin/RecipeTable';
import { IngredientPanel } from '@/features/admin/IngredientPanel';
import { amountForSize, formatAmount } from '@/features/admin/ingredient-units';
import type { AdminProduct, Ingredient, IngredientReceipt } from '@/types';

const coffee: Ingredient = {
  id: 'i-coffee',
  name: 'Cà phê Robusta rang xay',
  unit: 'GRAM',
  stock: 5000,
  lowStockThreshold: 1000,
  lowStock: false,
  usedInProducts: 4,
};
const milk: Ingredient = {
  id: 'i-milk',
  name: 'Sữa đặc',
  unit: 'MILLILITER',
  stock: 300,
  lowStockThreshold: 1000,
  lowStock: true,
  usedInProducts: 6,
};
const cup: Ingredient = {
  id: 'i-cup',
  name: 'Ly nhựa + nắp (ly lạnh)',
  unit: 'PIECE',
  stock: 0,
  lowStockThreshold: 100,
  lowStock: true,
  usedInProducts: 20,
};

const caPheSua: AdminProduct = {
  id: 'p-sua',
  name: 'Cà phê sữa',
  price: 29000,
  imageUrl: '',
  stock: 10,
  recipe: [
    { ingredientId: 'i-coffee', name: coffee.name, unit: 'GRAM', amount: 20, ingredientStock: 5000 },
    { ingredientId: 'i-milk', name: milk.name, unit: 'MILLILITER', amount: 30, ingredientStock: 300 },
  ],
};
const monMoi: AdminProduct = { id: 'p-moi', name: 'Món mới', price: 30000, imageUrl: '', stock: 0, recipe: [] };

describe('ingredient-units', () => {
  it('size M, L dùng 125 % và 150 % lượng gam/ml (làm tròn lên), cái thì giữ nguyên — giống API', () => {
    expect(amountForSize(20, 'GRAM', 'M')).toBe(25);
    expect(amountForSize(30, 'MILLILITER', 'M')).toBe(38);
    expect(amountForSize(20, 'GRAM', 'L')).toBe(30);
    expect(amountForSize(1, 'PIECE', 'L')).toBe(1);
  });

  it('hiện lượng kèm đơn vị', () => {
    expect(formatAmount(1250, 'GRAM')).toBe('1.250 g');
    expect(formatAmount(3, 'PIECE')).toBe('3 cái');
  });
});

describe('Tab Món & Công thức', () => {
  it('hiện công thức của từng món và số ly còn pha được', () => {
    render(<RecipeTable products={[caPheSua, monMoi]} ingredients={[coffee, milk, cup]} loading={false} onSaveRecipe={vi.fn()} />);

    const recipe = screen.getByRole('list', { name: 'Công thức Cà phê sữa' });
    expect(within(recipe).getByText('20 g')).toBeInTheDocument();
    expect(within(recipe).getByText('30 ml')).toBeInTheDocument();
    expect(screen.getByTestId('recipe-cups-p-sua')).toHaveTextContent('Còn pha được 10 ly');
    // Món chưa có công thức thì không bán được.
    expect(screen.getByTestId('recipe-cups-p-moi')).toHaveTextContent('Hết nguyên liệu');
    expect(screen.getByText(/Chưa có công thức/)).toBeInTheDocument();
  });

  it('sửa lượng, thêm nguyên liệu rồi Lưu: gửi đúng công thức mới', async () => {
    const onSaveRecipe = vi.fn().mockResolvedValue(true);
    render(<RecipeTable products={[caPheSua]} ingredients={[coffee, milk, cup]} loading={false} onSaveRecipe={onSaveRecipe} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sửa công thức' }));
    fireEvent.change(screen.getByLabelText('Lượng dòng 1'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: '＋ Thêm nguyên liệu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu công thức' }));

    await waitFor(() =>
      expect(onSaveRecipe).toHaveBeenCalledWith('p-sua', [
        { ingredientId: 'i-coffee', amount: 25 },
        { ingredientId: 'i-milk', amount: 30 },
        { ingredientId: 'i-cup', amount: 1 },
      ]),
    );
    // Lưu được thì đóng ô sửa.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sửa công thức' })).toBeInTheDocument());
  });

  it('chọn một nguyên liệu hai lần: báo lỗi và khoá nút Lưu', () => {
    render(<RecipeTable products={[caPheSua]} ingredients={[coffee, milk, cup]} loading={false} onSaveRecipe={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sửa công thức' }));
    fireEvent.change(screen.getByLabelText('Nguyên liệu dòng 2'), { target: { value: 'i-coffee' } });

    expect(screen.getByRole('alert')).toHaveTextContent('chọn hai lần');
    expect(screen.getByRole('button', { name: 'Lưu công thức' })).toBeDisabled();
  });

  it('xoá hết dòng thì không lưu được (món phải có ít nhất một nguyên liệu)', () => {
    render(<RecipeTable products={[caPheSua]} ingredients={[coffee, milk]} loading={false} onSaveRecipe={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sửa công thức' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xoá dòng 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xoá dòng 1' }));

    expect(screen.getByRole('button', { name: 'Lưu công thức' })).toBeDisabled();
  });
});

describe('Tab Nguyên liệu & Nhập hàng', () => {
  const receipts: IngredientReceipt[] = [
    {
      id: 'r1',
      ingredientId: 'i-coffee',
      ingredientName: coffee.name,
      unit: 'GRAM',
      quantity: 2000,
      cost: 400000,
      note: 'NCC Trung Nguyên',
      createdBy: 'admin',
      createdAt: '2026-12-01T02:00:00.000Z',
    },
  ];

  const renderPanel = (overrides: Partial<React.ComponentProps<typeof IngredientPanel>> = {}) =>
    render(
      <IngredientPanel
        ingredients={[coffee, milk, cup]}
        receipts={receipts}
        loading={false}
        onCreate={vi.fn()}
        onReceive={vi.fn()}
        onCount={vi.fn()}
        {...overrides}
      />,
    );

  it('hiện tồn kho theo đơn vị, cảnh báo sắp hết / hết hàng và lịch sử nhập', () => {
    renderPanel();

    expect(within(screen.getByTestId('ingredient-row-i-coffee')).getByText('5.000 g')).toBeInTheDocument();
    expect(within(screen.getByTestId('ingredient-row-i-milk')).getByText('Sắp hết')).toBeInTheDocument();
    expect(within(screen.getByTestId('ingredient-row-i-cup')).getByText('Hết hàng')).toBeInTheDocument();
    expect(screen.getByTestId('low-stock-count')).toHaveTextContent('2 nguyên liệu sắp hết');
    expect(within(screen.getByTestId('receipt-row-r1')).getByText('+2.000 g')).toBeInTheDocument();
    expect(within(screen.getByTestId('receipt-row-r1')).getByText('NCC Trung Nguyên')).toBeInTheDocument();
  });

  it('Nhập hàng: gửi số lượng, thành tiền, ghi chú; số lượng 0 thì không lưu được', async () => {
    const onReceive = vi.fn().mockResolvedValue(true);
    renderPanel({ onReceive });

    fireEvent.click(within(screen.getByTestId('ingredient-row-i-milk')).getByRole('button', { name: 'Nhập hàng' }));
    const form = screen.getByRole('form', { name: 'Nhập hàng Sữa đặc' });
    expect(within(form).getByRole('button', { name: 'Lưu phiếu nhập' })).toBeDisabled();

    fireEvent.change(within(form).getByLabelText('Số lượng nhập (ml)'), { target: { value: '2000' } });
    fireEvent.change(within(form).getByLabelText('Thành tiền (₫)'), { target: { value: '150000' } });
    fireEvent.change(within(form).getByLabelText('Ghi chú'), { target: { value: '  Hoá đơn 123  ' } });
    expect(within(form).getByText('Sau khi nhập: 2.300 ml')).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu phiếu nhập' }));

    await waitFor(() =>
      expect(onReceive).toHaveBeenCalledWith('i-milk', { quantity: 2000, cost: 150000, note: 'Hoá đơn 123' }),
    );
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Nhập hàng Sữa đặc' })).not.toBeInTheDocument());
  });

  it('Kiểm kê: gửi số đếm thực tế; chưa đổi số thì nút khoá', async () => {
    const onCount = vi.fn().mockResolvedValue(true);
    renderPanel({ onCount });

    fireEvent.click(within(screen.getByTestId('ingredient-row-i-coffee')).getByRole('button', { name: 'Kiểm kê' }));
    const form = screen.getByRole('form', { name: 'Kiểm kê Cà phê Robusta rang xay' });
    expect(within(form).getByRole('button', { name: 'Lưu số kiểm kê' })).toBeDisabled();

    fireEvent.change(within(form).getByLabelText('Số đếm thực tế (g)'), { target: { value: '4800' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu số kiểm kê' }));

    await waitFor(() => expect(onCount).toHaveBeenCalledWith('i-coffee', 4800));
  });

  it('Thêm nguyên liệu mới với đơn vị và ngưỡng cảnh báo', async () => {
    const onCreate = vi.fn().mockResolvedValue(true);
    renderPanel({ onCreate });

    fireEvent.click(screen.getByRole('button', { name: '＋ Thêm nguyên liệu' }));
    const form = screen.getByRole('form', { name: 'Thêm nguyên liệu' });
    fireEvent.change(within(form).getByLabelText('Tên nguyên liệu'), { target: { value: ' Bột cacao ' } });
    fireEvent.change(within(form).getByLabelText('Đơn vị'), { target: { value: 'GRAM' } });
    fireEvent.change(within(form).getByLabelText('Tồn ban đầu (g)'), { target: { value: '2000' } });
    fireEvent.change(within(form).getByLabelText('Cảnh báo khi còn ≤ (g)'), { target: { value: '300' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu nguyên liệu' }));

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith({ name: 'Bột cacao', unit: 'GRAM', stock: 2000, lowStockThreshold: 300 }),
    );
  });

  it('không nhập được số âm', () => {
    renderPanel();

    fireEvent.click(within(screen.getByTestId('ingredient-row-i-coffee')).getByRole('button', { name: 'Kiểm kê' }));
    const input = screen.getByLabelText('Số đếm thực tế (g)');
    fireEvent.change(input, { target: { value: '-50' } });

    expect(input).toHaveValue(0);
  });
});
