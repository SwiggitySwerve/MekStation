/**
 * The control of a number or of a choice. A choice is saved at once, a number
 * when the player leaves its field or presses Enter.
 */
import React, { useState } from 'react';

import type {
  CampaignOptionValue,
  ICampaignOptionField,
} from '@/types/campaign/options/workingOptions';

import { Input, Select } from '@/components/ui';

export interface OptionControlProps {
  readonly field: ICampaignOptionField;
  readonly id: string;
  readonly disabled: boolean;
  /** Ids of the texts that describe the control. */
  readonly describedBy: string;
  readonly refusal: (value: CampaignOptionValue) => string | undefined;
  readonly onChange: (value: CampaignOptionValue) => void;
}

function NumberField({
  field: { meta, value },
  id,
  disabled,
  describedBy,
  refusal,
  onChange,
}: OptionControlProps): React.ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(value);
  // A reset or a preset changed the value: what was typed no longer counts.
  if (saved !== value) {
    setSaved(value);
    setDraft(null);
    setError(undefined);
  }
  const commit = (): void => {
    if (draft === null) return;
    const next = draft.trim() === '' ? Number.NaN : Number(draft);
    const refused = refusal(next);
    setError(refused);
    if (refused) return;
    setDraft(null);
    if (next !== value) onChange(next);
  };
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      min={meta.min}
      max={meta.max}
      step={meta.step}
      value={draft ?? String(value)}
      disabled={disabled}
      error={error}
      aria-describedby={describedBy}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

export function OptionControl(props: OptionControlProps): React.ReactElement {
  const { field, id, disabled, describedBy, onChange } = props;
  const { choices } = field;
  if (!choices) return <NumberField {...props} />;
  return (
    <Select
      id={id}
      value={String(field.value)}
      disabled={disabled}
      aria-describedby={describedBy}
      options={choices.map(({ value, label }) => ({
        value: String(value),
        label,
      }))}
      onChange={(event) => onChange(choices[event.target.selectedIndex].value)}
    />
  );
}
