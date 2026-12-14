import { useState, type InputHTMLAttributes } from 'react';

import { formatTonnage } from '@/utils/physical/tonnage';
import { isValidWeight } from '@/utils/physical/weightUtils';

export interface ArmorTonnageInputOptions {
  readonly unit?: 'tons' | 'kg';
}

/** Display the measured tonnage (or integer kg for small support craft) without
 * writing it back to the design. Keep partial edits local, including an empty
 * field between keystrokes. */
export function useArmorTonnageInput(
  tons: number,
  onChange: (tons: number) => void,
  max?: number,
  options?: ArmorTonnageInputOptions,
): Pick<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onFocus' | 'onBlur' | 'onChange'
> {
  const [draft, setDraft] = useState<string | null>(null);
  const isKg = options?.unit === 'kg';
  const formatted = isValidWeight(tons)
    ? isKg
      ? String(Math.round(tons * 1000))
      : formatTonnage(tons, 1)
    : '';
  const value = formatted === '—' ? '' : formatted;
  return {
    value: draft ?? value,
    onFocus: () => setDraft(value),
    onBlur: () => setDraft(null),
    onChange: (event) => {
      const { value, valueAsNumber } = event.currentTarget;
      setDraft(value);
      if (!Number.isFinite(valueAsNumber)) return;
      if (max !== undefined && !isValidWeight(max)) return;
      const rawTons = isKg ? Math.round(valueAsNumber) / 1000 : valueAsNumber;
      const clamped = Math.max(0, rawTons);
      const next = max === undefined ? clamped : Math.min(max, clamped);
      if (Number.isFinite(next)) onChange(next === 0 ? 0 : next);
    },
  };
}
