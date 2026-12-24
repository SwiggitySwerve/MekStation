/**
 * The campaign's options, grouped. A change is saved at once; a number when
 * the player leaves its field. The page owns the change.
 */
import React, { useState } from 'react';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { Card, Input, Select } from '@/components/ui';
import {
  campaignOptionRefusal,
  campaignOptionSections,
  type CampaignOptionValue,
  type ICampaignOptionField,
} from '@/types/campaign/options/workingOptions';

export interface CampaignOptionsPanelProps {
  readonly options: ICampaignOptions;
  /** Why nothing can be changed now; the fields are then read-only. */
  readonly lockedReason?: string;
  /** `fieldId` is an option's key, or one of its parts. */
  readonly onChange: (fieldId: string, value: CampaignOptionValue) => void;
}

interface FieldProps {
  readonly field: ICampaignOptionField;
  readonly id: string;
  readonly disabled: boolean;
  readonly refusal: (value: CampaignOptionValue) => string | undefined;
  readonly onChange: (value: CampaignOptionValue) => void;
}

function NumberField({
  field: { meta, value },
  id,
  disabled,
  refusal,
  onChange,
}: FieldProps): React.ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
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
      aria-invalid={error ? true : undefined}
      aria-describedby={`${id}-about`}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

function OptionControl(props: FieldProps): React.ReactElement {
  const { field, id, disabled, onChange } = props;
  const { choices } = field;
  if (choices)
    return (
      <Select
        id={id}
        value={String(field.value)}
        disabled={disabled}
        aria-describedby={`${id}-about`}
        options={choices.map(({ value, label }) => ({
          value: String(value),
          label,
        }))}
        onChange={(event) =>
          onChange(choices[event.target.selectedIndex].value)
        }
      />
    );
  if (field.meta.type === 'boolean')
    return (
      <span className="flex min-h-[44px] items-center sm:justify-end">
        <input
          id={id}
          type="checkbox"
          className="accent-accent h-5 w-5"
          checked={field.value === true}
          disabled={disabled}
          aria-describedby={`${id}-about`}
          onChange={(event) => onChange(event.target.checked)}
        />
      </span>
    );
  return <NumberField {...props} />;
}

export function CampaignOptionsPanel({
  options,
  lockedReason,
  onChange,
}: CampaignOptionsPanelProps): React.ReactElement {
  return (
    <div className="space-y-6" data-testid="campaign-options-panel">
      {lockedReason ? (
        <p className="text-text-theme-secondary text-sm">{lockedReason}</p>
      ) : null}
      {campaignOptionSections(options).map(({ title, fields }) => (
        <Card key={title} className="p-4">
          <h2 className="text-text-theme-primary mb-2 text-base font-semibold">
            {title}
          </h2>
          <div className="divide-border-theme-subtle divide-y">
            {fields.map((field) => {
              const { label, description } = field.meta;
              const id = `campaign-option-${field.id}`;
              return (
                <div
                  key={field.id}
                  className={`grid gap-2 py-3 sm:grid-cols-[1fr_12rem] sm:items-center ${
                    field.meta.type === 'boolean' ? 'grid-cols-[1fr_auto]' : ''
                  }`}
                >
                  <div>
                    <label
                      htmlFor={id}
                      className="text-text-theme-primary text-sm font-medium"
                    >
                      {label}
                    </label>
                    <p
                      id={`${id}-about`}
                      className="text-text-theme-secondary text-sm"
                    >
                      {description}
                    </p>
                  </div>
                  <OptionControl
                    field={field}
                    id={id}
                    disabled={lockedReason !== undefined}
                    refusal={(value) =>
                      campaignOptionRefusal(options, field.id, value)
                    }
                    onChange={(value) => onChange(field.id, value)}
                  />
                </div>
              );
            })}
          </div>
        </Card>
      ))}
    </div>
  );
}
