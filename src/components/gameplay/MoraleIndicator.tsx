/**
 * Morale Indicator
 *
 * Per-side in-battle morale readout for the gameplay HUD. Renders the
 * current `MoraleLevel` for each side from the session's `battleMorale`
 * state, with a color and label that scale with the seven-level
 * ordinal scale (`ROUTED` … `OVERWHELMING`).
 *
 * This shows IN-BATTLE morale only — it is independent of campaign-layer
 * contract morale tracking.
 */

import React from 'react';

import {
  GameSide,
  MORALE_LEVELS,
  type MoraleLevel,
  type SideRecord,
} from '@/types/gameplay';

import { EXTRA_SIDE_LOOKS, isExtraSide } from './sideLook';
import { moraleLabel, turnSideLabel } from './turnSequence/turnPresentation';

// =============================================================================
// Types
// =============================================================================

export interface MoraleIndicatorProps {
  /** Per-side in-battle morale, from `IGameState.battleMorale`. */
  readonly battleMorale: SideRecord<MoraleLevel>;
  /** Optional className for layout overrides. */
  readonly className?: string;
  /** Row labels per side (viewer-relative "Allied"/"Opposing" in combat). */
  readonly sideLabels: Readonly<Partial<Record<GameSide, string>>>;
  /** One row per fighting side; the battle header lists the viewer's first. */
  readonly sideOrder: readonly GameSide[];
}

// =============================================================================
// Helpers
// =============================================================================

/** Tactical HUD status tokens for the battle header's compact readout. */
function compactMoraleColorClass(level: MoraleLevel): string {
  const ordinal = MORALE_LEVELS.indexOf(level);
  const steady = MORALE_LEVELS.indexOf('STEADY');
  if (ordinal <= MORALE_LEVELS.indexOf('BROKEN')) return 'text-tactical-danger';
  if (ordinal < steady) return 'text-tactical-warning';
  if (ordinal === steady) return 'text-tactical-text';
  return 'text-tactical-success';
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the dense readout the battle header's turn rail mounts beside its
 * force groups: one row per side with a seven-step meter. Reads from
 * `battleMorale` directly so the indicator stays in lockstep with the
 * event-sourced morale state.
 */
export function MoraleIndicator({
  battleMorale,
  sideLabels,
  sideOrder,
  className = '',
}: MoraleIndicatorProps): React.ReactElement {
  // More than two rows would outgrow the header as one column.
  const columns =
    sideOrder.length > 2
      ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-2'
      : 'grid-cols-2 lg:grid-cols-1';
  return (
    <div
      className={`grid min-w-0 gap-x-4 gap-y-1 ${columns} ${className}`}
      data-testid="morale-indicator"
      data-variant="compact"
      aria-label="Per-side combat morale"
      role="group"
    >
      {sideOrder.map((side) => {
        const level = battleMorale[side] ?? 'STEADY';
        const label = sideLabels[side] ?? turnSideLabel(side, sideOrder);
        const ordinal = MORALE_LEVELS.indexOf(level) + 1;
        return (
          <div
            key={side}
            data-side={side}
            className={`flex min-w-0 items-center justify-center gap-1.5 lg:justify-between ${isExtraSide(side) ? EXTRA_SIDE_LOOKS[side].varClass : ''}`}
            data-testid={`morale-row-${side}`}
          >
            <span className="text-tactical-text-muted text-[10px] font-semibold tracking-[0.06em] uppercase">
              {label}
            </span>
            <span
              role="meter"
              title={`${label} morale: ${moraleLabel(level)}`}
              aria-valuemin={1}
              aria-valuemax={MORALE_LEVELS.length}
              aria-valuenow={ordinal}
              aria-label={`${label} morale: ${moraleLabel(level)}, ${ordinal} of ${MORALE_LEVELS.length}`}
              className={`flex items-center gap-1.5 text-xs font-semibold ${compactMoraleColorClass(level)}`}
              data-testid={`morale-level-${side}`}
            >
              <span className="sr-only">{moraleLabel(level)}</span>
              <span className="flex items-end gap-px" aria-hidden="true">
                {MORALE_LEVELS.map((step, index) => (
                  <span
                    key={step}
                    className={`w-[3px] rounded-[1px] ${
                      index < ordinal
                        ? 'bg-current'
                        : 'bg-tactical-border-strong/40'
                    }`}
                    style={{ height: `${4 + index}px` }}
                  />
                ))}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
