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
 * sits next to the weapons it re-gates.
 *
 * @spec openspec/changes/attack-phase-intent-composer/specs/tactical-attack-intent/spec.md
 */

import React from 'react';

import type { Facing } from '@/types/gameplay';

import type { ITwistOption } from './AttackIntentComposer.model';

import { FOCUS_RING, SECTION_LABEL } from './composer.theme';

export interface TwistControlProps {
  readonly options: readonly ITwistOption[];
  readonly onSetTwist: (twist: Facing | null) => void;
}

export function TwistControl({
  options,
  onSetTwist,
}: TwistControlProps): React.ReactElement {
  return (
    <div
      className="flex flex-none items-center gap-2"
      data-testid="attack-twist-control"
      role="radiogroup"
      aria-label="Torso twist"
    >
      <span className={SECTION_LABEL} aria-hidden="true">
        Torso Twist
      </span>
      <div className="border-tactical-border flex items-stretch overflow-hidden rounded border">
        {options.map((option, index) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={option.active}
            onClick={() => onSetTwist(option.facing)}
            data-testid={`twist-option-${option.key}`}
            data-twist-active={option.active ? 'true' : undefined}
            className={`min-h-11 px-2.5 text-xs font-medium whitespace-nowrap transition-colors lg:pointer-fine:min-h-7 ${FOCUS_RING} ${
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

export default TwistControl;
