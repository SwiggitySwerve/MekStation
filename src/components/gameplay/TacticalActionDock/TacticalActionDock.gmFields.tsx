import React from 'react';

import { Input, Select } from '@/components/ui/Input';

/** The number typed, or NaN for an empty field. */
export const whole = (text: string): number =>
  text.trim() === '' ? Number.NaN : Number(text);

/** A labelled whole-number field. */
export function NumberField({
  name,
  label,
  value,
  min,
  max,
  onEdit,
}: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly min?: number;
  readonly max?: number;
  readonly onEdit: (value: string) => void;
}): React.ReactElement {
  return (
    <div className="w-24">
      <Input
        type="number"
        inputMode="numeric"
        step={1}
        min={min}
        max={max}
        variant="compact"
        label={label}
        value={value}
        onChange={(event) => onEdit(event.target.value)}
        data-testid={`gm-value-${name}`}
      />
    </div>
  );
}

/** A labelled list of choices. */
export function ChoiceField({
  name,
  label,
  value,
  options,
  wide = false,
  onEdit,
}: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ value: string; label: string }>;
  /** As wide as the form, for long choices. */
  readonly wide?: boolean;
  readonly onEdit: (value: string) => void;
}): React.ReactElement {
  return (
    <div className={wide ? 'w-full' : 'w-44 max-w-full'}>
      <Select
        variant="compact"
        label={label}
        value={value}
        options={options}
        onChange={(event) => onEdit(event.target.value)}
        data-testid={`gm-value-${name}`}
      />
    </div>
  );
}
