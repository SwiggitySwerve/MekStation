import { useState, type ComponentProps, type ReactElement } from 'react';

import { Input } from '@/components/ui';

interface WholeNumberFieldProps extends Omit<
  ComponentProps<typeof Input>,
  'value' | 'onChange' | 'onBlur' | 'type' | 'min' | 'max'
> {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  /** What an empty field means, and which number shows as empty. */
  readonly emptyValue?: number;
  readonly onValue: (value: number) => void;
}

/**
 * A whole number passed on while it is typed. The text stays as typed until
 * the field is left; a text below the minimum changes nothing.
 */
export function WholeNumberField({
  value,
  min,
  max,
  emptyValue,
  onValue,
  ...input
}: WholeNumberFieldProps): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const read = (text: string): number | undefined => {
    if (text === '') return emptyValue;
    const typed = Math.round(Number(text));
    return typed >= min ? Math.min(max, typed) : undefined;
  };
  // A number changed elsewhere, or refused, replaces the text.
  const typed = draft === null ? undefined : read(draft);
  const keepsDraft = draft !== null && (typed === undefined || typed === value);

  return (
    <Input
      {...input}
      type="number"
      min={min}
      max={max}
      value={keepsDraft ? draft : value === emptyValue ? '' : value}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        const next = read(text);
        if (next !== undefined && next !== value) onValue(next);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
