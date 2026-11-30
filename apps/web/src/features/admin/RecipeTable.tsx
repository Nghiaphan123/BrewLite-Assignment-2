'use client';

import Image from 'next/image';
import { useState } from 'react';
import { Spinner } from '@/components/Skeleton';
import type { AdminProduct, Ingredient } from '@/types';
import { stockLevel } from './stock-level';
import { MAX_RECIPE_AMOUNT, UNIT_SHORT, amountForSize, clampInt, formatAmount } from './ingredient-units';

interface RecipeTableProps {
  products: AdminProduct[];
  /** Danh sách nguyên liệu để chọn khi sửa công thức. */
  ingredients: Ingredient[];
  loading: boolean;
  /** Lưu công thức mới. Trả về true khi lưu được, để bảng đóng ô sửa. */
  onSaveRecipe: (productId: string, items: Array<{ ingredientId: string; amount: number }>) => Promise<boolean>;
}

interface DraftLine {
  ingredientId: string;
  amount: number;
}

const formatVND = (value: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);

const LEVEL_BADGE = {
  ok: 'bg-emerald-100 text-emerald-800',
  low: 'bg-amber-100 text-amber-800',
  out: 'bg-red-100 text-red-800',
} as const;

const inputClass =
  'rounded border border-stone-300 px-2 py-1 text-xs text-stone-800 focus:border-emerald-800 focus:outline-none';

/**
 * Tab "Món & Công thức" của trang admin.
 * Mỗi món không có tồn kho riêng: số ly còn pha được tính từ công thức và tồn kho nguyên liệu.
 * Admin bấm "Sửa công thức" để đổi nguyên liệu hoặc lượng dùng cho một ly size S.
 */
export function RecipeTable({ products, ingredients, loading, onSaveRecipe }: RecipeTableProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);

  const ingredientById = new Map(ingredients.map((i) => [i.id, i]));

  const startEdit = (product: AdminProduct) => {
    setEditingId(product.id);
    setDraft(product.recipe.map((line) => ({ ingredientId: line.ingredientId, amount: line.amount })));
  };

  const updateLine = (index: number, patch: Partial<DraftLine>) =>
    setDraft((lines) => lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  const addLine = () => {
    const used = new Set(draft.map((line) => line.ingredientId));
    const next = ingredients.find((i) => !used.has(i.id));
    if (next) setDraft((lines) => [...lines, { ingredientId: next.id, amount: 1 }]);
  };

  const chosen = draft.map((line) => line.ingredientId);
  const hasDuplicate = new Set(chosen).size !== chosen.length;
  const draftValid = draft.length > 0 && !hasDuplicate && draft.every((line) => line.amount >= 1);

  const save = async (productId: string) => {
    setSaving(true);
    try {
      if (await onSaveRecipe(productId, draft)) setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  const visible = products.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-3">
      <input
        type="text"
        placeholder="Tìm món..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-emerald-700 focus:outline-none sm:w-64"
      />

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-stone-500">
          {products.length === 0 ? 'Chưa có món nào trong hệ thống.' : 'Không tìm thấy kết quả phù hợp.'}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((product) => {
            const level = stockLevel(product.stock);
            const editing = editingId === product.id;
            return (
              <article
                key={product.id}
                data-testid={`recipe-row-${product.id}`}
                className="rounded-xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-center gap-3">
                    {product.imageUrl && (
                      <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-stone-100">
                        <Image src={product.imageUrl} alt={product.name} fill sizes="48px" unoptimized className="object-cover" />
                      </span>
                    )}
                    <div>
                      <p className="font-semibold text-stone-900">{product.name}</p>
                      <p className="text-xs text-stone-500">{formatVND(product.price)} (size S)</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      data-testid={`recipe-cups-${product.id}`}
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${LEVEL_BADGE[level]}`}
                    >
                      {level === 'out' ? 'Hết nguyên liệu' : `Còn pha được ${product.stock} ly`}
                    </span>
                    {!editing && (
                      <button
                        type="button"
                        onClick={() => startEdit(product)}
                        className="rounded border border-emerald-800 px-3 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                      >
                        Sửa công thức
                      </button>
                    )}
                  </div>
                </div>

                {!editing ? (
                  product.recipe.length === 0 ? (
                    <p className="mt-3 text-xs font-medium text-red-600">
                      Chưa có công thức: món này không bán được cho tới khi thêm nguyên liệu.
                    </p>
                  ) : (
                    <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Công thức ${product.name}`}>
                      {product.recipe.map((line) => {
                        const short = line.ingredientStock < line.amount;
                        return (
                          <li
                            key={line.ingredientId}
                            className={`rounded-full px-2.5 py-1 text-xs ${
                              short ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-700'
                            }`}
                          >
                            <strong>{formatAmount(line.amount, line.unit)}</strong> {line.name}
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : (
                  <div className="mt-4 space-y-2 rounded-lg bg-stone-50 p-3">
                    <p className="text-xs text-stone-500">
                      Lượng cho <strong>một ly size S</strong>. Size M dùng 125 %, size L dùng 150 % lượng gam/ml;
                      nguyên liệu đếm theo cái (ly, trứng...) giữ nguyên.
                    </p>
                    {draft.map((line, index) => {
                      const ingredient = ingredientById.get(line.ingredientId);
                      return (
                        <div key={index} className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Nguyên liệu dòng ${index + 1}`}
                            value={line.ingredientId}
                            onChange={(e) => updateLine(index, { ingredientId: e.target.value })}
                            className={`min-w-48 ${inputClass}`}
                          >
                            {ingredients.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={MAX_RECIPE_AMOUNT}
                            aria-label={`Lượng dòng ${index + 1}`}
                            value={line.amount}
                            onChange={(e) => updateLine(index, { amount: clampInt(parseInt(e.target.value, 10), MAX_RECIPE_AMOUNT) })}
                            className={`w-20 text-right ${inputClass}`}
                          />
                          <span className="w-8 text-xs text-stone-500">{ingredient ? UNIT_SHORT[ingredient.unit] : ''}</span>
                          {ingredient && ingredient.unit !== 'PIECE' && (
                            <span className="text-xs text-stone-400">
                              M: {amountForSize(line.amount, ingredient.unit, 'M')} · L: {amountForSize(line.amount, ingredient.unit, 'L')}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setDraft((lines) => lines.filter((_, i) => i !== index))}
                            aria-label={`Xoá dòng ${index + 1}`}
                            className="rounded px-2 py-1 text-xs font-bold text-red-700 hover:bg-red-50"
                          >
                            Xoá
                          </button>
                        </div>
                      );
                    })}
                    {hasDuplicate && (
                      <p role="alert" className="text-xs font-medium text-red-600">
                        Một nguyên liệu đang được chọn hai lần. Hãy gộp lại thành một dòng.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={addLine}
                        disabled={draft.length >= ingredients.length}
                        className="rounded border border-stone-300 px-3 py-1 text-xs font-bold text-stone-700 hover:bg-white disabled:opacity-40"
                      >
                        ＋ Thêm nguyên liệu
                      </button>
                      <button
                        type="button"
                        onClick={() => void save(product.id)}
                        disabled={saving || !draftValid}
                        className="rounded bg-emerald-800 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-40"
                      >
                        {saving ? '...' : 'Lưu công thức'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded px-3 py-1 text-xs font-semibold text-stone-600 hover:bg-white"
                      >
                        Huỷ
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
