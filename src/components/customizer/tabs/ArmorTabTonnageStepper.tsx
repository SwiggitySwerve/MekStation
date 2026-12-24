/**
 * Armor Tonnage stepper: the shared minus | value | plus control, with the value
 * shown as tonnes ("19.0 t") so it matches the summary bar. While the field has focus it shows
 * what the user is typing; every edit still commits straight away.
 */

import React from 'react';

import { Stepper } from '@/components/ui/Stepper';
import { roundTonnage, tonnageDifference } from '@/utils/physical/tonnage';

import { useArmorTonnageInput } from '../shared/useArmorTonnageInput';
import { customizerStyles as cs } from '../styles';

interface ArmorTabTonnageStepperProps {
  readonly value: number;
  readonly max: number;
  readonly disabled: boolean;
  readonly onChange: (tonnage: number) => void;
}

const STEP = 0.5;

export function ArmorTabTonnageStepper({
  value,
  max,
  disabled,
  onChange,
}: ArmorTabTonnageStepperProps): React.ReactElement {
  const input = useArmorTonnageInput(value, onChange);
  const measured = roundTonnage(value);
  const unavailable = !Number.isFinite(measured) || !Number.isFinite(max);

  return (
    <Stepper
      label="Armor Tonnage"
      noun="armor tonnage"
      value={measured}
      step={STEP}
      // The next value only gives the direction: the sum is taken in
      // hundredths, so binary drift and -0 never reach the design.
      onChange={(next) =>
        onChange(
          next < measured
            ? Math.max(0, tonnageDifference(measured, STEP))
            : Math.min(max, tonnageDifference(measured, -STEP)),
        )
      }
      disabled={disabled || unavailable}
      decreaseDisabled={measured <= 0}
      increaseDisabled={tonnageDifference(max, measured) <= 0}
      className="w-full"
    >
      {/* The value box: "19.0" and its unit centred together; the whole box
          focuses the field. */}
      <label className="border-border-theme hover:border-border-theme-strong focus-within:border-accent flex min-h-11 min-w-0 flex-1 cursor-text items-center justify-center gap-1 border bg-[var(--field-surface,var(--surface-deep))] text-sm transition-colors">
        <input
          type="number"
          aria-label="Armor Tonnage"
          {...input}
          disabled={disabled}
          min={0}
          max={max}
          step={STEP}
          className={`text-text-theme-primary w-[4.5ch] rounded-none border-0 bg-transparent p-0 text-right font-semibold tabular-nums focus-visible:outline-none ${cs.input.noSpinners}`}
        />
        <span className="text-text-theme-secondary" aria-hidden="true">
          t
        </span>
      </label>
    </Stepper>
  );
}
