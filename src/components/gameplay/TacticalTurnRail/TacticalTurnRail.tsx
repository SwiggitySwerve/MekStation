/**
 * TacticalTurnRail
 *
 * Horizontal top-band rail that displays the activation order for the
 * current phase. Replaces `PhaseBanner` in the `top-band` ShellSlot.
 *
 * Layout (desktop — one compact dark-ink strip, hairline dividers):
 *   [Round N / PHASE · pending] [Allied force chips] [Opposing force chips]
 *   [Morale] [Primary advance]
 * Narrow viewports stack: header row (phase, status, advance, drawer), then
 * one horizontally scrolling row per force, then a one-line morale readout.
 *
 * Unit chip states (per spec "Tactical Turn Order Rail"):
 *   active    — force-tinted fill and border, live dot
 *   upcoming  — raised steel chip, "Pending" (queue still waits on it)
 *   completed — muted, checkmark, struck name, "Moved" / "Done"
 *   standby   — raised steel chip, secondary text (no per-unit activations)
 * Progress comes from the projection's `unresolvedUnits`, the same list
 * behind the pending badge and the phase-advance gate.
 *   skipped   — italic, muted
 *   destroyed — strikethrough, dark red
 *   withdrawn — italic, muted, arrow icon
 *
 * Wave 7.0 Gate 4 invariant (MUST NOT be violated):
 *   Rail clicks call `onUnitSelect` → `setSelectedUnit` ONLY.
 *   `setActiveUnit` is owned exclusively by the game engine.
 *
 * @spec openspec/changes/add-tactical-turn-order-and-phase-rail/specs/tactical-map-interface/spec.md
 *   "Tactical Turn Order Rail" ADDED requirement
 *   "Phase Progression Controls" ADDED requirement
 */

import React, { useMemo } from 'react';

import { getPhaseRailLabel } from '@/components/gameplay/EventLogDisplay.helpers';
import { MoraleIndicator } from '@/components/gameplay/MoraleIndicator';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import type {
  IRailUnit,
  TacticalTurnRailProps,
} from './TacticalTurnRail.types';

import { PhaseAdvanceControl } from './TacticalTurnRail.advance';
import { ForceGroup } from './TacticalTurnRail.forceGroup';
import {
  deriveHiddenUnitStatus,
  deriveUnitStatus,
} from './TacticalTurnRail.status';
import { RailToken } from './TacticalTurnRail.token';
import {
  RAIL_HAIRLINE_CLASS,
  RAIL_SURFACE_CLASS,
  type ForceTone,
} from './TacticalTurnRail.tokens';

export function getPhaseBgClass(phase: GamePhase): string {
  switch (phase) {
    case GamePhase.Initiative:
      return 'bg-blue-700';
    case GamePhase.Movement:
      return 'bg-green-700';
    case GamePhase.WeaponAttack:
      return 'bg-red-700';
    case GamePhase.PhysicalAttack:
      return 'bg-orange-700';
    case GamePhase.Heat:
      return 'bg-yellow-700';
    case GamePhase.End:
      return 'bg-surface-raised';
    default:
      return 'bg-surface-raised';
  }
}

// ---------------------------------------------------------------------------
// Blocker badge
// ---------------------------------------------------------------------------

interface BlockerBadgeProps {
  readonly count: number;
  readonly phase: GamePhase;
}

function BlockerBadge({
  count,
  phase,
}: BlockerBadgeProps): React.ReactElement | null {
  if (count === 0) return null;

  const phaseLabel = getPhaseRailLabel(phase).toLowerCase();

  return (
    <div
      // Outlined, not filled: amber fill is reserved for the advance action.
      className="border-tactical-primary/50 text-tactical-primary flex flex-shrink-0 items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[11px] font-semibold"
      data-testid="rail-blocker-badge"
      aria-label={`${count} unit${count === 1 ? '' : 's'} awaiting ${phaseLabel}`}
      role="status"
    >
      <span className="font-bold">{count}</span>
      <span>pending</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * TacticalTurnRail — replaces PhaseBanner in the `top-band` ShellSlot.
 *
 * Shows phase/round header, per-unit activation tokens, and blocker badge.
 * The drawer toggle (mobile record-sheet) is preserved from PhaseBanner.
 */
export function TacticalTurnRail({
  projection,
  gameUnits,
  unitStates,
  shellMode,
  playerSide,
  turn,
  phase,
  isHiddenFromViewer,
  selectedUnitId,
  onUnitSelect,
  drawer,
  phaseAdvanceControl,
  battleMorale,
  wrapMorale,
  className = '',
}: TacticalTurnRailProps): React.ReactElement {
  const phaseStripe = getPhaseBgClass(phase);
  const phaseLabel = getPhaseRailLabel(phase);

  // Build enriched rail units from the projection's initiativeOrder.
  const railUnits: IRailUnit[] = useMemo(() => {
    const unitMap = new Map(gameUnits.map((u) => [u.id, u]));
    return projection.initiativeOrder.map((unitId) => {
      const gameUnit = unitMap.get(unitId);
      const hidden = isHiddenFromViewer(unitId);
      const status = (hidden ? deriveHiddenUnitStatus : deriveUnitStatus)(
        unitId,
        projection,
        unitStates,
      );
      return {
        id: unitId,
        name: gameUnit?.name ?? unitId,
        side: unitStates[unitId]?.side ?? gameUnit?.side ?? null,
        status,
        isActive: status === 'active',
        prone: !hidden && unitStates[unitId]?.prone === true,
      };
    });
  }, [projection, gameUnits, unitStates, isHiddenFromViewer]);

  // Replay mode: show a label indicating read-only historical state.
  const isReplayMode = shellMode === 'replay';
  const isSpectatorMode = shellMode === 'spectator';
  const useViewerRelativeLabels = shellMode === 'combat';
  const alliedSide = useViewerRelativeLabels ? playerSide : GameSide.Player;
  const opposingSide =
    alliedSide === GameSide.Player ? GameSide.Opponent : GameSide.Player;
  const alliedUnits = railUnits.filter((unit) => unit.side === alliedSide);
  const opposingUnits = railUnits.filter((unit) => unit.side === opposingSide);
  const unassignedUnits = railUnits.filter((unit) => unit.side === null);
  function renderToken(unit: IRailUnit, tone: ForceTone): React.ReactNode {
    return (
      <RailToken
        unit={unit}
        tone={tone}
        isSelected={unit.id === selectedUnitId}
        onClick={onUnitSelect}
        shellMode={shellMode}
        phase={projection.phase}
      />
    );
  }
  const alliedLabel = useViewerRelativeLabels ? 'Allied' : 'Player';
  const opposingLabel = useViewerRelativeLabels ? 'Opposing' : 'Opponent';
  const moraleReadout = battleMorale ? (
    <MoraleIndicator
      variant="compact"
      battleMorale={battleMorale}
      sideOrder={[alliedSide, opposingSide]}
      sideLabels={
        {
          [alliedSide]: alliedLabel,
          [opposingSide]: opposingLabel,
        } as Record<GameSide, string>
      }
      className={`border-t pt-1.5 lg:w-[9.5rem] lg:flex-shrink-0 lg:self-center lg:border-t-0 lg:border-l lg:px-3 lg:pt-0 ${RAIL_HAIRLINE_CLASS}`}
    />
  ) : null;

  return (
    <div
      className={`${RAIL_SURFACE_CLASS} flex flex-shrink-0 flex-col gap-2 border-b px-3 py-2 lg:h-[4.5rem] lg:flex-row lg:items-stretch lg:gap-0 lg:px-0 lg:py-0 ${RAIL_HAIRLINE_CLASS} ${className}`}
      data-testid="tactical-turn-rail"
      data-phase={phase}
      role="region"
      aria-label={`Turn ${turn} — ${phaseLabel} phase activation rail`}
    >
      {/* Header row on narrow viewports; its children join the strip on lg.
          The status cluster reserves room for its longest content (stripe,
          "Physical Attack" and a pending badge), so when the actions cannot
          fit beside it they wrap to their own line instead of truncating the
          phase or overlapping the badge. */}
      <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 lg:contents">
        <div
          className="flex min-w-0 flex-[1_1_17rem] items-center gap-2.5 lg:flex-none lg:pr-3"
          data-testid="rail-header-status"
        >
          {/* Phase colour survives as a thin stripe, not a full-band fill. */}
          <span
            className={`${phaseStripe} h-9 w-[3px] flex-shrink-0 rounded-full lg:h-auto lg:self-stretch lg:rounded-none`}
            aria-hidden="true"
            data-testid="rail-phase-stripe"
          />
          <div className="flex min-w-0 flex-col leading-tight">
            <span
              className="text-tactical-text-muted text-[10px] font-semibold tracking-[0.16em] uppercase tabular-nums"
              data-testid="turn-number"
            >
              Round {turn}
            </span>
            {/* `phase-name` testid preserved from PhaseBanner (smoke + SR contract). */}
            <span
              className="text-tactical-text-strong truncate text-[15px] font-bold tracking-[0.06em] uppercase"
              data-testid="phase-name"
            >
              {phaseLabel}
            </span>
          </div>
          {(shellMode === 'combat' || shellMode === 'gm') && (
            <BlockerBadge count={projection.blockers.length} phase={phase} />
          )}
          {isReplayMode && (
            <span
              className="border-tactical-border-strong text-tactical-text flex-shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase"
              data-testid="rail-mode-badge-replay"
              aria-label="Replay mode — read only"
            >
              Replay
            </span>
          )}
          {isSpectatorMode && (
            <span
              className="border-tactical-border-strong text-tactical-text flex-shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase"
              data-testid="rail-mode-badge-spectator"
              aria-label="Spectator mode"
            >
              Spectator
            </span>
          )}
        </div>
        <div
          className="ml-auto flex flex-wrap justify-end gap-2 lg:contents"
          data-testid="rail-header-actions"
        >
          {phaseAdvanceControl && (
            <PhaseAdvanceControl
              key={`${turn}-${phase}-${phaseAdvanceControl.label}`}
              control={phaseAdvanceControl}
              className={`lg:order-last lg:border-l lg:px-3 ${RAIL_HAIRLINE_CLASS}`}
            />
          )}
          {/* Mobile drawer toggle (preserved from PhaseBanner) */}
          {drawer && (
            <button
              type="button"
              onClick={drawer.onToggleDrawer}
              className="border-tactical-border-strong text-tactical-text hover:bg-tactical-surface-hover focus-visible:outline-tactical-text-strong h-11 flex-shrink-0 rounded-[3px] border px-3 text-xs font-semibold tracking-wide uppercase focus-visible:outline focus-visible:outline-2 lg:hidden"
              data-testid="record-sheet-drawer-toggle"
              aria-expanded={drawer.isDrawerOpen}
              aria-controls="record-sheet-drawer"
            >
              {drawer.isDrawerOpen ? 'Close Sheet' : 'Record Sheet'}
            </button>
          )}
        </div>
      </div>

      {/* Force roster: stacked rows when narrow, side-by-side on lg. */}
      <div
        className={`lg:divide-tactical-border lg:border-tactical-border grid w-full min-w-0 flex-1 gap-1.5 lg:h-full lg:gap-0 lg:divide-x lg:border-l ${
          unassignedUnits.length > 0
            ? 'h-44 grid-rows-3 lg:grid-cols-3 lg:grid-rows-1'
            : 'h-[7.5rem] grid-rows-2 lg:grid-cols-2 lg:grid-rows-1'
        }`}
        data-testid="rail-token-strip"
        aria-label="Unit activation order"
      >
        <ForceGroup
          id="allied"
          label={`${alliedLabel} Force`}
          units={alliedUnits}
          renderUnit={(unit) => renderToken(unit, 'allied')}
        />
        <ForceGroup
          id="opposing"
          label={`${opposingLabel} Force`}
          units={opposingUnits}
          renderUnit={(unit) => renderToken(unit, 'opposing')}
        />
        {unassignedUnits.length > 0 && (
          <ForceGroup
            id="unassigned"
            label="Unassigned"
            units={unassignedUnits}
            renderUnit={(unit) => renderToken(unit, 'unassigned')}
          />
        )}
      </div>

      {moraleReadout &&
        (wrapMorale ? wrapMorale(moraleReadout) : moraleReadout)}
    </div>
  );
}

export default TacticalTurnRail;
