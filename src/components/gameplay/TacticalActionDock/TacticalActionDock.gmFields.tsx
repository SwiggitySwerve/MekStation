import React from 'react';

import { Input, Select } from '@/components/ui/Input';

/** The number typed, or NaN for an empty field. */
export const whole = (text: string): number =>
  text.trim() === '' ? Number.NaN : Number(text);

/** A list writes its labels once, above the first row. */
const labelled = (label: string, hidden: boolean) =>
  hidden ? { 'aria-label': label } : { label };

/** A labelled whole-number field. */
export function NumberField({
  name,
  label,
  value,
  min,
  max,
  hideLabel = false,
  onEdit,
}: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly min?: number;
  readonly max?: number;
  /** Only read out. */
  readonly hideLabel?: boolean;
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
        {...labelled(label, hideLabel)}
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
  hideLabel = false,
  onEdit,
}: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ value: string; label: string }>;
  /** As wide as the form, for long choices. */
  readonly wide?: boolean;
  /** Only read out. */
  readonly hideLabel?: boolean;
  readonly onEdit: (value: string) => void;
}): React.ReactElement {
  return (
    <div className={wide ? 'w-full' : 'w-44 max-w-full'}>
      <Select
        variant="compact"
        {...labelled(label, hideLabel)}
        value={value}
        options={options}
        onChange={(event) => onEdit(event.target.value)}
        data-testid={`gm-value-${name}`}
      />
    </div>
  );
}
