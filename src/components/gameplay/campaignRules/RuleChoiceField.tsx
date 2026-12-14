import { useId, type ReactElement } from 'react';

import {
  formatRuleValue,
  ruleDefinition,
  type HouseRuleChoice,
  type HouseRuleKey,
} from './ruleDisplay';

export interface IRuleChoiceFieldProps {
  readonly ruleKey: HouseRuleKey;
  /** The stored override, if any. An own value of 0 is a real choice. */
  readonly override: { readonly value: unknown } | undefined;
  /** Differs from the pinned default, per the campaign resolver. */
  readonly changed: boolean;
  readonly invalid: boolean;
  readonly disabled: boolean;
  readonly defaultRadioRef: (element: HTMLInputElement | null) => void;
  readonly onSelect: (key: HouseRuleKey, choice: HouseRuleChoice) => void;
  readonly onReset: (key: HouseRuleKey) => void;
}

const radioLabelClass =
  'border-border-theme-subtle has-[:checked]:border-accent has-[:checked]:bg-accent-muted/30 has-[:focus-visible]:ring-text-theme-primary text-text-theme-primary flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70 has-[:focus-visible]:ring-2';

export function RuleChoiceField({
  ruleKey,
  override,
  changed,
  invalid,
  disabled,
  defaultRadioRef,
  onSelect,
  onReset,
}: IRuleChoiceFieldProps): ReactElement {
  const id = useId();
  const definition = ruleDefinition(ruleKey);
  const current = override ? override.value : definition.defaultValue;
  const describedBy = [
    `${id}-description`,
    changed ? `${id}-changed` : undefined,
    invalid ? `${id}-error` : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={`rounded-lg border p-3 ${invalid ? 'border-red-500/70' : changed ? 'border-accent/60' : 'border-border-theme-subtle'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p
            id={`${id}-label`}
            className="text-text-theme-primary text-sm font-medium"
          >
            {definition.label}
          </p>
          <p id={`${id}-description`} className="text-text-theme-muted text-xs">
            {definition.description}{' '}
            <span className="whitespace-nowrap">
              Applies to the {definition.scope}.
            </span>
          </p>
        </div>
        {override !== undefined && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onReset(ruleKey)}
            aria-label={`Reset ${definition.label}`}
            className="text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-text-theme-primary min-h-[44px] rounded px-2 text-sm underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70"
          >
            Reset
          </button>
        )}
      </div>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={describedBy}
        className="mt-2 flex flex-wrap gap-2"
      >
        {definition.choices.map((choice) => {
          const isDefault = choice === definition.defaultValue;
          return (
            <label key={String(choice)} className={radioLabelClass}>
              <input
                ref={isDefault ? defaultRadioRef : undefined}
                type="radio"
                name={`${id}-choice`}
                value={String(choice)}
                checked={!invalid && current === choice}
                disabled={disabled}
                onChange={() => onSelect(ruleKey, choice)}
                className="accent-[var(--color-accent)]"
              />
              {formatRuleValue(choice)}
              {isDefault ? ' (default)' : ''}
            </label>
          );
        })}
      </div>
      {changed && (
        <p
          id={`${id}-changed`}
          className="text-accent mt-2 text-xs font-medium"
        >
          Changed from {formatRuleValue(definition.defaultValue)}
        </p>
      )}
      {invalid && (
        <p id={`${id}-error`} className="mt-2 text-xs text-red-400">
          This saved choice is not allowed ({String(JSON.stringify(current))}).
          Pick a listed option or reset it.
        </p>
      )}
    </div>
  );
}
