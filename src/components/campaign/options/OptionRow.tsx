/**
 * One option: its control, why it cannot be changed, and, when it differs from
 * a new campaign, what it was and a button that asks to reset it.
 */
import React from 'react';

import type {
  CampaignOptionValue,
  ICampaignOptionState,
} from '@/types/campaign/options/workingOptions';

import { Checkbox, IconButton } from '@/components/ui';

import { OptionControl, type OptionControlProps } from './OptionControl';

export const optionElementId = (id: string): string => `campaign-option-${id}`;

/** A value as the page writes it. */
export function optionValueText(
  { choices }: ICampaignOptionState,
  value: CampaignOptionValue,
): string {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  return choices?.find((one) => one.value === value)?.label ?? String(value);
}

export interface OptionRowProps {
  readonly field: ICampaignOptionState;
  /** Nothing on the page can be changed. */
  readonly locked: boolean;
  /** The id of a line above the row that says why it cannot be changed. */
  readonly whyId?: string;
  readonly refusal: OptionControlProps['refusal'];
  readonly onChange: (value: CampaignOptionValue) => void;
  readonly onReset?: () => void;
}

export function OptionRow({
  field,
  locked,
  whyId,
  refusal,
  onChange,
  onReset,
}: OptionRowProps): React.ReactElement {
  const { label, description, type } = field.meta;
  const { unavailable } = field;
  const id = optionElementId(field.id);
  const disabled = locked || unavailable !== undefined;
  const checkbox = type === 'boolean' && !field.choices;
  const describedBy = [`${id}-about`, unavailable && (whyId ?? `${id}-why`)]
    .filter(Boolean)
    .join(' ');
  const why = unavailable && !whyId && (
    <p id={`${id}-why`} className="text-text-theme-primary text-xs">
      {unavailable}
    </p>
  );
  const changed = !field.isDefault && (
    <div className="text-text-theme-secondary flex items-center gap-2 text-xs">
      <span className="text-accent">
        Changed. New campaign: {optionValueText(field, field.defaultValue)}
      </span>
      {onReset && !disabled && (
        <IconButton icon="undo" label={`Reset ${label}`} onClick={onReset} />
      )}
    </div>
  );

  if (checkbox)
    return (
      <div className="py-2" data-testid={`option-${field.id}`}>
        <Checkbox
          id={id}
          label={label}
          description={<span id={`${id}-about`}>{description}</span>}
          aria-describedby={describedBy}
          checked={field.value === true}
          disabled={disabled}
          onChange={onChange}
        />
        <div className="pl-6">
          {why}
          {changed}
        </div>
      </div>
    );
  return (
    <div
      className="grid gap-2 py-2 sm:grid-cols-[1fr_12rem] sm:items-center"
      data-testid={`option-${field.id}`}
    >
      <div>
        <label
          htmlFor={id}
          className={`text-text-theme-primary text-sm font-medium ${disabled ? 'opacity-60' : ''}`}
        >
          {label}
        </label>
        <p id={`${id}-about`} className="text-text-theme-secondary text-xs">
          {description}
        </p>
        {why}
        {changed}
      </div>
      <OptionControl
        field={field}
        id={id}
        disabled={disabled}
        describedBy={describedBy}
        refusal={refusal}
        onChange={onChange}
      />
    </div>
  );
}
