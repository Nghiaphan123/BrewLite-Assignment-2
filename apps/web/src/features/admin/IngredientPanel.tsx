'use client';

import React, { useState } from 'react';
import { Spinner } from '@/components/Skeleton';
import type { Ingredient, IngredientReceipt, IngredientUnit } from '@/types';
import {
  INGREDIENT_UNITS,
  MAX_INGREDIENT_AMOUNT,
  UNIT_LABEL,
  UNIT_SHORT,
  clampInt,
  formatAmount,
} from './ingredient-units';

export interface NewIngredientInput {
  name: string;
  unit: IngredientUnit;
  stock: number;
  lowStockThreshold: number;
}

export interface ReceiptInput {
  quantity: number;
  cost: number;
  note: string;
}

interface IngredientPanelProps {
  ingredients: Ingredient[];
  receipts: IngredientReceipt[];
  loading: boolean;
  /** Các hàm trả về true khi API lưu được, để panel đóng form tương ứng. */
  onCreate: (input: NewIngredientInput) => Promise<boolean>;
  onReceive: (id: string, input: ReceiptInput) => Promise<boolean>;
  onCount: (id: string, stock: number) => Promise<boolean>;
}

const formatVND = (value: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);

const formatDate = (value: string) =>
  new Date(value).toLocaleString('vi-VN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const inputClass =
  'rounded border border-stone-300 px-2 py-1 text-xs text-stone-800 focus:border-emerald-800 focus:outline-none';

/** Form đang mở trên một dòng: nhập hàng hoặc kiểm kê. */
type RowForm = { id: string; kind: 'receive' } | { id: string; kind: 'count' };

/**
 * Tab "Nguyên liệu & Nhập hàng" của trang admin.
 * - Bảng nguyên liệu: tồn kho, ngưỡng cảnh báo, số món đang dùng.
 * - "Nhập hàng" cộng thêm vào kho và lưu phiếu nhập; "Kiểm kê" đặt lại số tồn sau khi đếm kho.
 * - Lịch sử phiếu nhập ở cuối trang.
 */
export function IngredientPanel({
  ingredients,
  receipts,
  loading,
  onCreate,
  onReceive,
  onCount,
}: IngredientPanelProps) {
  const [search, setSearch] = useState('');
  const [rowForm, setRowForm] = useState<RowForm | null>(null);
  const [saving, setSaving] = useState(false);

  // Form nhập hàng / kiểm kê của dòng đang mở.
  const [quantity, setQuantity] = useState(0);
  const [cost, setCost] = useState(0);
  const [note, setNote] = useState('');
  const [countValue, setCountValue] = useState(0);

  // Form thêm nguyên liệu mới.
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState<IngredientUnit>('GRAM');
  const [newStock, setNewStock] = useState(0);
  const [newThreshold, setNewThreshold] = useState(0);

  const openReceive = (ingredient: Ingredient) => {
    setRowForm({ id: ingredient.id, kind: 'receive' });
    setQuantity(0);
    setCost(0);
    setNote('');
  };

  const openCount = (ingredient: Ingredient) => {
    setRowForm({ id: ingredient.id, kind: 'count' });
    setCountValue(ingredient.stock);
  };

  const run = async (action: () => Promise<boolean>, onDone: () => void) => {
    setSaving(true);
    try {
      if (await action()) onDone();
    } finally {
      setSaving(false);
    }
  };

  const submitReceive = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    void run(() => onReceive(id, { quantity, cost, note: note.trim() }), () => setRowForm(null));
  };

  const submitCount = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    void run(() => onCount(id, countValue), () => setRowForm(null));
  };

  const submitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      () => onCreate({ name: newName.trim(), unit: newUnit, stock: newStock, lowStockThreshold: newThreshold }),
      () => {
        setCreating(false);
        setNewName('');
        setNewStock(0);
        setNewThreshold(0);
      },
    );
  };

  const visible = ingredients.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()));
  const lowCount = ingredients.filter((i) => i.lowStock).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="text"
          placeholder="Tìm nguyên liệu..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-emerald-700 focus:outline-none sm:w-64"
        />
        <div className="flex items-center gap-3">
          {lowCount > 0 && (
            <span data-testid="low-stock-count" className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
              {lowCount} nguyên liệu sắp hết
            </span>
          )}
          <button
            type="button"
            onClick={() => setCreating((open) => !open)}
            className="rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-900"
          >
            {creating ? 'Đóng' : '＋ Thêm nguyên liệu'}
          </button>
        </div>
      </div>

      {creating && (
        <form
          onSubmit={submitCreate}
          aria-label="Thêm nguyên liệu"
          className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 sm:grid-cols-5 sm:items-end"
        >
          <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
            Tên nguyên liệu
            <input
              required
              maxLength={100}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ví dụ: Bột cacao"
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
          <label className="text-xs font-semibold text-stone-700">
            Đơn vị
            <select
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value as IngredientUnit)}
              className={`mt-1 w-full ${inputClass}`}
            >
              {INGREDIENT_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {UNIT_LABEL[unit]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-stone-700">
            Tồn ban đầu ({UNIT_SHORT[newUnit]})
            <input
              type="number"
              min={0}
              max={MAX_INGREDIENT_AMOUNT}
              value={newStock}
              onChange={(e) => setNewStock(clampInt(parseInt(e.target.value, 10), MAX_INGREDIENT_AMOUNT))}
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
          <label className="text-xs font-semibold text-stone-700">
            Cảnh báo khi còn ≤ ({UNIT_SHORT[newUnit]})
            <input
              type="number"
              min={0}
              max={MAX_INGREDIENT_AMOUNT}
              value={newThreshold}
              onChange={(e) => setNewThreshold(clampInt(parseInt(e.target.value, 10), MAX_INGREDIENT_AMOUNT))}
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
          <div className="sm:col-span-5">
            <button
              type="submit"
              disabled={saving || newName.trim() === ''}
              className="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-40"
            >
              {saving ? 'Đang lưu...' : 'Lưu nguyên liệu'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-stone-500">
          {ingredients.length === 0 ? 'Chưa có nguyên liệu nào.' : 'Không tìm thấy kết quả phù hợp.'}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-stone-700">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs font-bold uppercase tracking-wider text-stone-600">
                <tr>
                  <th className="px-5 py-3.5">Nguyên liệu</th>
                  <th className="px-5 py-3.5">Tồn kho</th>
                  <th className="px-5 py-3.5">Ngưỡng cảnh báo</th>
                  <th className="px-5 py-3.5">Dùng trong</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {visible.map((ingredient) => {
                  const open = rowForm?.id === ingredient.id ? rowForm.kind : null;
                  const unit = UNIT_SHORT[ingredient.unit];
                  return (
                    <React.Fragment key={ingredient.id}>
                      <tr data-testid={`ingredient-row-${ingredient.id}`} className="transition hover:bg-stone-50/70">
                        <td className="px-5 py-4 font-semibold text-stone-900">{ingredient.name}</td>
                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${
                              ingredient.stock <= 0
                                ? 'bg-red-100 text-red-800'
                                : ingredient.lowStock
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {formatAmount(ingredient.stock, ingredient.unit)}
                          </span>
                          {ingredient.stock > 0 && ingredient.lowStock && (
                            <span className="ml-2 text-xs font-semibold text-amber-600">Sắp hết</span>
                          )}
                          {ingredient.stock <= 0 && <span className="ml-2 text-xs font-semibold text-red-600">Hết hàng</span>}
                        </td>
                        <td className="px-5 py-4 text-xs text-stone-600">{formatAmount(ingredient.lowStockThreshold, ingredient.unit)}</td>
                        <td className="px-5 py-4 text-xs text-stone-600">{ingredient.usedInProducts} món</td>
                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => (open === 'receive' ? setRowForm(null) : openReceive(ingredient))}
                              className="rounded bg-emerald-800 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-900"
                            >
                              Nhập hàng
                            </button>
                            <button
                              type="button"
                              onClick={() => (open === 'count' ? setRowForm(null) : openCount(ingredient))}
                              className="rounded border border-stone-300 px-3 py-1 text-xs font-bold text-stone-700 hover:bg-stone-100"
                            >
                              Kiểm kê
                            </button>
                          </div>
                        </td>
                      </tr>

                      {open === 'receive' && (
                        <tr className="bg-emerald-50/40">
                          <td colSpan={5} className="px-5 py-3">
                            <form
                              onSubmit={(e) => submitReceive(e, ingredient.id)}
                              aria-label={`Nhập hàng ${ingredient.name}`}
                              className="flex flex-wrap items-end gap-3"
                            >
                              <label className="text-xs font-semibold text-stone-700">
                                Số lượng nhập ({unit})
                                <input
                                  type="number"
                                  min={1}
                                  max={MAX_INGREDIENT_AMOUNT}
                                  value={quantity}
                                  onChange={(e) => setQuantity(clampInt(parseInt(e.target.value, 10), MAX_INGREDIENT_AMOUNT))}
                                  className={`mt-1 block w-28 ${inputClass}`}
                                />
                              </label>
                              <label className="text-xs font-semibold text-stone-700">
                                Thành tiền (₫)
                                <input
                                  type="number"
                                  min={0}
                                  step={1000}
                                  value={cost}
                                  onChange={(e) => setCost(clampInt(parseInt(e.target.value, 10), 1_000_000_000))}
                                  className={`mt-1 block w-32 ${inputClass}`}
                                />
                              </label>
                              <label className="min-w-40 flex-1 text-xs font-semibold text-stone-700">
                                Ghi chú
                                <input
                                  maxLength={200}
                                  value={note}
                                  onChange={(e) => setNote(e.target.value)}
                                  placeholder="Nhà cung cấp, số hoá đơn..."
                                  className={`mt-1 block w-full ${inputClass}`}
                                />
                              </label>
                              <span className="text-xs text-stone-500">
                                Sau khi nhập: {formatAmount(ingredient.stock + quantity, ingredient.unit)}
                              </span>
                              <button
                                type="submit"
                                disabled={saving || quantity < 1}
                                className="rounded bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-40"
                              >
                                {saving ? '...' : 'Lưu phiếu nhập'}
                              </button>
                            </form>
                          </td>
                        </tr>
                      )}

                      {open === 'count' && (
                        <tr className="bg-stone-50">
                          <td colSpan={5} className="px-5 py-3">
                            <form
                              onSubmit={(e) => submitCount(e, ingredient.id)}
                              aria-label={`Kiểm kê ${ingredient.name}`}
                              className="flex flex-wrap items-end gap-3"
                            >
                              <label className="text-xs font-semibold text-stone-700">
                                Số đếm thực tế ({unit})
                                <input
                                  type="number"
                                  min={0}
                                  max={MAX_INGREDIENT_AMOUNT}
                                  value={countValue}
                                  onChange={(e) => setCountValue(clampInt(parseInt(e.target.value, 10), MAX_INGREDIENT_AMOUNT))}
                                  className={`mt-1 block w-28 ${inputClass}`}
                                />
                              </label>
                              <span className="text-xs text-stone-500">
                                Dùng khi đếm kho thấy lệch (hao hụt, đổ vỡ). Hàng mới về thì bấm &quot;Nhập hàng&quot;.
                              </span>
                              <button
                                type="submit"
                                disabled={saving || countValue === ingredient.stock}
                                className="rounded bg-stone-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-900 disabled:opacity-40"
                              >
                                {saving ? '...' : 'Lưu số kiểm kê'}
                              </button>
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-stone-900">Lịch sử nhập hàng</h3>
        {receipts.length === 0 ? (
          <p className="rounded-xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
            Chưa có phiếu nhập nào.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-stone-700">
                <thead className="border-b border-stone-200 bg-stone-50 font-bold uppercase tracking-wider text-stone-600">
                  <tr>
                    <th className="px-4 py-3">Thời gian</th>
                    <th className="px-4 py-3">Nguyên liệu</th>
                    <th className="px-4 py-3">Số lượng</th>
                    <th className="px-4 py-3">Thành tiền</th>
                    <th className="px-4 py-3">Ghi chú</th>
                    <th className="px-4 py-3">Người nhập</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {receipts.map((receipt) => (
                    <tr key={receipt.id} data-testid={`receipt-row-${receipt.id}`}>
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(receipt.createdAt)}</td>
                      <td className="px-4 py-2.5 font-semibold text-stone-900">{receipt.ingredientName}</td>
                      <td className="px-4 py-2.5">+{formatAmount(receipt.quantity, receipt.unit)}</td>
                      <td className="px-4 py-2.5">{receipt.cost > 0 ? formatVND(receipt.cost) : '—'}</td>
                      <td className="px-4 py-2.5 text-stone-500">{receipt.note || '—'}</td>
                      <td className="px-4 py-2.5 text-stone-500">{receipt.createdBy ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
