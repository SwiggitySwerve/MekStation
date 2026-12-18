/**
 * Morale Indicator
 *
 * Per-side in-battle morale readout for the gameplay HUD. Renders the
 * current `MoraleLevel` for each side from the session's `battleMorale`
 * state, with a color and label that scale with the seven-level
 * ordinal scale (`ROUTED` … `OVERWHELMING`).
 *
 * This shows IN-BATTLE morale only — it is independent of campaign-layer
 * `Contract Morale Tracking` (design D3).
 *
 * @spec openspec/changes/compact-battle-header/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/add-combat-morale-and-withdrawal/tasks.md § 4.3
 */

import React from 'react';

import { GameSide, MORALE_LEVELS, type MoraleLevel } from '@/types/gameplay';

import { moraleLabel, turnSideLabel } from './turnSequence/turnPresentation';

// =============================================================================
// Types
// =============================================================================

export interface MoraleIndicatorProps {
  /** Per-side in-battle morale, from `IGameState.battleMorale`. */
  readonly battleMorale: Record<GameSide, MoraleLevel>;
  /** Optional className for layout overrides. */
  readonly className?: string;
  /**
   * `panel` is the standalone card; `compact` is the dense two-row readout
   * the battle header's turn rail mounts beside its force groups.
   */
  readonly variant?: 'panel' | 'compact';
  /** Row labels per side (viewer-relative "Allied"/"Opposing" in combat). */
  readonly sideLabels?: Readonly<Record<GameSide, string>>;
  /** Row order; the battle header lists the viewer's force first. */
  readonly sideOrder?: readonly GameSide[];
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Tailwind text color for a morale level — red at the broken end,
 * green at the inspired end, neutral at `STEADY`.
 */
function moraleColorClass(level: MoraleLevel): string {
  const ordinal = MORALE_LEVELS.indexOf(level);
  const steady = MORALE_LEVELS.indexOf('STEADY');
  if (ordinal <= MORALE_LEVELS.indexOf('BROKEN')) return 'text-red-400';
  if (ordinal < steady) return 'text-amber-400';
  if (ordinal === steady) return 'text-text-theme-secondary';
  if (ordinal < MORALE_LEVELS.indexOf('OVERWHELMING')) {
    return 'text-emerald-400';
  }
  return 'text-emerald-300';
}

const DEFAULT_SIDE_LABELS: Readonly<Record<GameSide, string>> = {
  [GameSide.Player]: turnSideLabel(GameSide.Player),
  [GameSide.Opponent]: turnSideLabel(GameSide.Opponent),
};
const DEFAULT_SIDE_ORDER: readonly GameSide[] = [
  GameSide.Player,
  GameSide.Opponent,
];

/** Tactical HUD status tokens for the battle header's compact readout. */
function compactMoraleColorClass(level: MoraleLevel): string {
  const ordinal = MORALE_LEVELS.indexOf(level);
  const steady = MORALE_LEVELS.indexOf('STEADY');
  if (ordinal <= MORALE_LEVELS.indexOf('BROKEN')) return 'text-tactical-danger';
  if (ordinal < steady) return 'text-tactical-warning';
  if (ordinal === steady) return 'text-tactical-text';
  return 'text-tactical-success';
}

function CompactMoraleRows({
  battleMorale,
  sideLabels,
  sideOrder,
  className,
}: Required<
  Pick<MoraleIndicatorProps, 'battleMorale' | 'sideLabels' | 'sideOrder'>
> & { readonly className: string }): React.ReactElement {
  return (
    <div
      className={`grid min-w-0 grid-cols-2 gap-x-4 gap-y-1 lg:grid-cols-1 ${className}`}
      data-testid="morale-indicator"
      data-variant="compact"
      aria-label="Per-side combat morale"
      role="group"
    >
      {sideOrder.map((side) => {
        const level = battleMorale[side];
        const label = sideLabels[side];
        const ordinal = MORALE_LEVELS.indexOf(level) + 1;
        return (
          <div
            key={side}
            className="flex min-w-0 items-center justify-center gap-1.5 lg:justify-between"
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

// =============================================================================
// Component
// =============================================================================

/**
 * Renders one row per side: `{Side}: {MoraleLevel}` with a color cue.
 * Reads from `battleMorale` directly so the indicator stays in lockstep
 * with the event-sourced morale state.
 */
export function MoraleIndicator({
  battleMorale,
  className = '',
  variant = 'panel',
  sideLabels = DEFAULT_SIDE_LABELS,
  sideOrder = DEFAULT_SIDE_ORDER,
}: MoraleIndicatorProps): React.ReactElement {
  if (variant === 'compact') {
    return (
      <CompactMoraleRows
        battleMorale={battleMorale}
        sideLabels={sideLabels}
        sideOrder={sideOrder}
        className={className}
      />
    );
  }
  return (
    <div
      className={`bg-surface-raised grid grid-cols-2 gap-x-2 rounded px-2 py-1 lg:flex lg:flex-col lg:gap-1 lg:px-3 lg:py-2 ${className}`}
      data-testid="morale-indicator"
      aria-label="Per-side combat morale"
    >
      <span className="text-text-theme-secondary sr-only text-xs font-medium uppercase lg:not-sr-only">
        Morale
      </span>
      {sideOrder.map((side) => {
        const level = battleMorale[side];
        return (
          <div
            key={side}
            className="flex min-w-0 items-center justify-between gap-2 text-xs lg:gap-3 lg:text-sm"
            data-testid={`morale-row-${side}`}
          >
            <span className="text-text-theme-secondary">
              {sideLabels[side]}
            </span>
            <span
              className={`font-semibold ${moraleColorClass(level)}`}
              data-testid={`morale-level-${side}`}
            >
              {moraleLabel(level)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default MoraleIndicator;
