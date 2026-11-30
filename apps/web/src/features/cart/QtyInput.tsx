'use client';

import React, { useState } from 'react';
import { clampQty } from '@/features/product/ingredients';

interface QtyInputProps {
  value: number;
  /** Số lượng tối đa được phép (đã tính nguyên liệu, topping và giới hạn 99 ly). */
  max: number;
  onChange: (qty: number) => void;
  /** Gọi khi khách gõ hoặc bấm vượt quá `max`, để trang hiện thông báo. */
  onLimit?: () => void;
  /** Bấm − khi đang là 1 (giỏ hàng: xóa dòng). Không có thì nút − dừng ở 1. */
  onBelowOne?: () => void;
  testId?: string;
  size?: 'sm' | 'md';
}

/**
 * Ô số lượng: bấm − / + hoặc gõ số trực tiếp.
 * Số gõ vào được kẹp trong 1..max khi rời ô hoặc nhấn Enter; vượt quá thì báo qua `onLimit`.
 */
export function QtyInput({ value, max, onChange, onLimit, onBelowOne, testId, size = 'sm' }: QtyInputProps) {
  // Chữ khách đang gõ; null = không gõ, hiển thị đúng `value`.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (raw: string) => {
    const wanted = Number.parseInt(raw, 10);
    setDraft(null);
    if (Number.isNaN(wanted)) return;
    const next = clampQty(wanted, max);
    if (wanted > max) onLimit?.();
    if (next !== value) onChange(next);
  };

  const button =
    size === 'md'
      ? 'h-9 w-9 border border-[#002C22]'
      : 'h-8 w-8';
  const buttonClass = `${button} rounded-full bg-white text-lg font-bold text-[#002C22] transition hover:bg-[#002C22] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#002C22] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-[#002C22]`;

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label="Giảm số lượng"
        disabled={value <= 1 && !onBelowOne}
        onClick={() => (value <= 1 ? onBelowOne?.() : onChange(value - 1))}
        className={buttonClass}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={Math.max(1, max)}
        aria-label="Số lượng"
        data-testid={testId}
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit((event.target as HTMLInputElement).value);
        }}
        className="w-12 rounded-md border border-stone-300 bg-white py-1 text-center text-sm font-bold text-black [appearance:textfield] focus:border-[#002C22] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        aria-label="Tăng số lượng"
        disabled={value >= max}
        onClick={() => {
          if (value >= max) {
            onLimit?.();
            return;
          }
          onChange(value + 1);
        }}
        className={buttonClass}
      >
        +
      </button>
    </div>
  );
}
