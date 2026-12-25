import React, { useState } from 'react';

import { AppIcon } from './AppIcon';
import { disabledButtonClasses } from './Button';
import { CONTROL_HEIGHT } from './controlSize';

interface StepperProps {
  /** What is counted, for example "Walk MP"; read out, not drawn. */
  label: string;
  /** What "Decrease" and "Increase" name, where it is not `label`. */
  noun?: string;
  value: number;
  /** Gets the next value from the buttons; the caller clamps it. */
  onChange: (next: number) => void;
  /**
   * Gets typed text: at once when it is a number within `min` and `max`,
   * else when the player leaves the field or presses Enter. An emptied field
   * sends nothing. Without it the number changes by the buttons only.
   */
  onInput?: (raw: string) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** Only when reaching `min` or `max` is not the reason. */
  decreaseDisabled?: boolean;
  increaseDisabled?: boolean;
  id?: string;
  describedBy?: string;
  /** Width classes. */
  className?: string;
  testIds?: { decrease?: string; input?: string; increase?: string };
  /** For the number field, for example `aria-invalid` or a data attribute. */
  inputProps?: React.ComponentProps<'input'> & {
    [data: `data-${string}`]: string | undefined;
  };
  /** Stands in place of the number field, for a value with its unit in it. */
  children?: React.ReactNode;
}

const buttonClasses = `focus-visible:ring-accent ${CONTROL_HEIGHT} min-w-11 border border-border-theme bg-surface-raised !px-2 !py-0 text-sm text-text-theme-primary hover:bg-border-theme focus-visible:ring-2 focus-visible:outline-none ${disabledButtonClasses}`;

/** A number between a minus and a plus button; all three are equally high. */
export function Stepper({
  label,
  noun = label,
  value,
  onChange,
  onInput,
  min,
  max,
  step = 1,
  disabled = false,
  decreaseDisabled = min !== undefined && value <= min,
  increaseDisabled = max !== undefined && value >= max,
  id,
  describedBy,
  className = 'w-40',
  testIds,
  inputProps,
  children,
}: StepperProps): React.ReactElement {
  // What the player is typing. The field shows it until it is left, so a
  // half-typed number is never rewritten under the cursor.
  const [draft, setDraft] = useState<{ text: string; sent: boolean } | null>(
    null,
  );
  const type = (text: string): void => {
    const typed = Number(text);
    const sent =
      text !== '' &&
      (min === undefined || typed >= min) &&
      (max === undefined || typed <= max);
    setDraft({ text, sent });
    if (sent) onInput?.(text);
  };
  const finish = (): void => {
    if (draft && !draft.sent && draft.text !== '') onInput?.(draft.text);
    setDraft(null);
  };
  return (
    <div className={`flex shrink-0 items-stretch ${className}`}>
      <button
        type="button"
        onClick={() => onChange(value - step)}
        disabled={disabled || decreaseDisabled}
        className={`!rounded-r-none ${buttonClasses}`}
        data-testid={testIds?.decrease}
        aria-label={`Decrease ${noun}`}
      >
        <AppIcon name="remove" size="inline" />
      </button>
      {children ?? (
        <input
          id={id}
          type="number"
          aria-label={label}
          aria-describedby={describedBy}
          value={draft?.text ?? value}
          onChange={onInput && ((event) => type(event.target.value))}
          onBlur={finish}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish();
          }}
          readOnly={!onInput}
          disabled={disabled}
          min={min}
          max={max}
          step={step}
          data-testid={testIds?.input}
          {...inputProps}
          className={`${CONTROL_HEIGHT} border-border-theme text-text-theme-primary focus-visible:ring-accent min-w-11 flex-1 [appearance:textfield] rounded-none border bg-[var(--field-surface,var(--surface-deep))] px-2 py-1 text-center text-sm focus-visible:ring-2 focus-visible:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
        />
      )}
      <button
        type="button"
        onClick={() => onChange(value + step)}
        disabled={disabled || increaseDisabled}
        className={`!rounded-l-none ${buttonClasses}`}
        data-testid={testIds?.increase}
        aria-label={`Increase ${noun}`}
      >
        <AppIcon name="add" size="inline" />
      </button>
    </div>
  );
}
