/** Shared form pieces for the solo battle activation controls. */
import React, { useId } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';

import { Button } from '@/components/ui/Button';

import { passAction } from './soloBattleBoard.model';

export const fieldsetClass = 'flex flex-col gap-2';
export const legendClass =
  'text-text-theme-secondary mb-1 text-xs font-semibold tracking-wide uppercase';
export const optionClass =
  'border-border-theme bg-surface-base has-[:checked]:border-accent has-[:checked]:bg-surface-raised has-[:disabled]:text-text-theme-muted flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-text-theme-primary';
export const actionRowClass = 'flex flex-wrap gap-2 pt-1';

interface IRadioGroupProps<T extends string> {
  readonly label: string;
  readonly options: readonly {
    readonly value: T;
    readonly label: React.ReactNode;
    readonly disabled?: boolean;
  }[];
  readonly value: T | null;
  readonly onChange: (value: T) => void;
}

/** Native radios: arrow keys move between options, Tab leaves the group. */
export function RadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: IRadioGroupProps<T>): React.ReactElement {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className={fieldsetClass}>
      <span id={id} className={legendClass}>
        {label}
      </span>
      {options.map((option) => (
        <label key={option.value} className={optionClass}>
          <input
            type="radio"
            name={id}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
            className="accent-accent h-4 w-4 shrink-0"
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

export interface IPassProps {
  readonly unitId: string;
  readonly busy: boolean;
  readonly onAction: (action: CampaignAction) => void;
}

export function PassButton({
  unitId,
  busy,
  onAction,
}: IPassProps): React.ReactElement {
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={busy}
      onClick={() => onAction(passAction(unitId))}
    >
      Pass Activation
    </Button>
  );
}

/** Fallback when no planner applies: the activation can still be passed. */
export function PassActivationOnly(props: IPassProps): React.ReactElement {
  return (
    <div className={actionRowClass}>
      <PassButton {...props} />
    </div>
  );
}
