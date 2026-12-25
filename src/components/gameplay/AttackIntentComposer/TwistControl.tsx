/**
 * TwistControl (change `attack-phase-intent-composer`, phase 2/3,
 * design D7).
 *
 * Torso twist as a composer intent item: three explicit states (Twist
 * Left / Straight / Twist Right) whose facings come from the canonical
 * `getTwistedFacing` via `buildTwistOptions`, so the composed value is
 * EXACTLY what `torsoTwist` declares at Fire. Selecting a state calls
 * `onSetTwist(facing | null)` — arc recomputation is a derived concern
 * (the palette and map read `composedTwist` live), and clearing restores
 * prior gating by construction.
 *
 * Rendered as an inline segmented control in the weapons header so twist
 * sits next to the weapons it re-gates. In a narrow panel the label wraps
 * above the segments and the segments share the width, so no option clips.
 */

import React from 'react';

import type { Facing } from '@/types/gameplay';

import type {
  ITurretControl,
  ITwistOption,
} from './AttackIntentComposer.model';

import { FOCUS_RING, SECTION_LABEL } from './composer.theme';

export interface TwistControlProps {
  readonly options: readonly ITwistOption[];
  readonly onSetTwist: (twist: Facing | null) => void;
  /** A turret or a turning main gun in place of a torso. */
  readonly turret?: {
    readonly label: string;
    readonly testId: ITurretControl['testId'] | 'twist';
  };
}

export function TwistControl({
  options,
  onSetTwist,
  turret,
}: TwistControlProps): React.ReactElement {
  const testId = turret?.testId ?? 'twist';
  return (
    <div
      className="flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
      data-testid={`attack-${testId}-control`}
      role="radiogroup"
      aria-label={turret?.label ?? 'Torso twist'}
    >
      <span className={SECTION_LABEL} aria-hidden="true">
        {turret?.label ?? 'Torso Twist'}
      </span>
      <div
        className={`border-tactical-border max-w-full min-w-0 items-stretch overflow-hidden rounded border ${turret ? 'grid grid-cols-3' : 'flex'}`}
      >
        {options.map((option, index) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={option.active}
            onClick={() => onSetTwist(option.facing)}
            data-testid={`${testId}-option-${option.key}`}
            data-twist-active={option.active ? 'true' : undefined}
            className={`min-h-11 min-w-0 flex-1 px-2.5 text-xs leading-tight font-medium transition-colors lg:pointer-fine:min-h-7 ${FOCUS_RING} ${
              index > 0 ? 'border-tactical-border border-l' : ''
            } ${
              option.active
                ? 'bg-tactical-text/12 text-tactical-text-strong shadow-[inset_0_-2px_0_var(--tactical-text)]'
                : 'text-tactical-text-secondary hover:bg-tactical-surface-hover hover:text-tactical-text cursor-pointer bg-transparent'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
