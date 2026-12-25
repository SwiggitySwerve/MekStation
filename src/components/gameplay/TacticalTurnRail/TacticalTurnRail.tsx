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
 * Unit cells (compact grid, short unique name only; status words stay in
 * the accessible name and tooltip):
 *   active    — strong force fill, inset force ring, live dot
 *   upcoming  — force fill (the queue still waits on it)
 *   standby   — force fill (no per-unit activations this phase)
 *   completed — hollow, small checked square
 *   skipped   — dashed outline, italic, dash glyph
 *   destroyed — dashed red outline, struck name, cross glyph
 *   withdrawn — dashed outline, italic, arrow glyph
 * Progress comes from the projection's `unresolvedUnits`, the same list
 * behind the pending badge and the phase-advance gate.
 *
 * Wave 7.0 Gate 4 invariant (MUST NOT be violated):
 *   Rail clicks call `onUnitSelect` → `setSelectedUnit` ONLY.
 *   `setActiveUnit` is owned exclusively by the game engine.
 */

import React, { useMemo } from 'react';

import { getPhaseRailLabel } from '@/components/gameplay/EventLogDisplay.helpers';
import { MoraleIndicator } from '@/components/gameplay/MoraleIndicator';
import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';

import type {
  IRailUnit,
  TacticalTurnRailProps,
} from './TacticalTurnRail.types';

import { PassActivation } from './PassActivation';
import { PhaseAdvanceControl } from './TacticalTurnRail.advance';
import { ForceGroup } from './TacticalTurnRail.forceGroup';
import { railForces } from './TacticalTurnRail.forces';
import { shortUnitLabels } from './TacticalTurnRail.labels';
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
      className="text-tactical-primary flex flex-shrink-0 items-center gap-1 text-[10px] font-semibold tabular-nums"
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
  rosterOnly = false,
  projection,
  gameUnits,
  unitStates,
  shellMode,
  playerSide,
  turn,
  phase,
  stageLabel,
  phaseHelp,
  goal,
  passControl,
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
  const phaseLabel = stageLabel ?? getPhaseRailLabel(phase);

  // Build enriched rail units from the projection's initiativeOrder.
  const railUnits: IRailUnit[] = useMemo(() => {
    const unitMap = new Map(gameUnits.map((u) => [u.id, u]));
    // Duplicate names retain their numbers when initiative changes.
    const roster = new Set(projection.initiativeOrder);
    const shortNames = shortUnitLabels(
      gameUnits.filter((unit) => roster.has(unit.id)),
    );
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
        shortName: shortNames.get(unitId),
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
  const sides = battleSides(gameUnits);
  const freeForAll = isFreeForAll(sides);
  const forces = railForces(sides, playerSide, shellMode === 'combat').map(
    (force) => ({
      ...force,
      units: railUnits.filter((unit) => unit.side === force.side),
    }),
  );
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
  const twoRows = [...forces.map((force) => force.units), unassignedUnits].some(
    (group) => group.length > 2,
  );
  // Up to eight groups wrap onto more lines instead of one fixed strip.
  const railHeight = freeForAll
    ? 'lg:min-h-14'
    : twoRows
      ? 'lg:h-[4.25rem]'
      : 'lg:h-14';
  const stripColumns = freeForAll
    ? 'grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] max-h-40 overflow-y-auto lg:max-h-none'
    : unassignedUnits.length > 0
      ? 'sm:grid-cols-3'
      : 'sm:grid-cols-2';
  const moraleReadout = battleMorale ? (
    <MoraleIndicator
      variant="compact"
      battleMorale={battleMorale}
      sideOrder={forces.map((force) => force.side)}
      sideLabels={Object.fromEntries(
        forces.map((force) => [force.side, force.name]),
      )}
      className={`border-t pt-1 ${freeForAll ? 'lg:w-[15rem]' : 'lg:w-[7.5rem]'} lg:flex-shrink-0 lg:self-center lg:border-t-0 lg:border-l lg:px-2 lg:pt-0 ${RAIL_HAIRLINE_CLASS}`}
    />
  ) : null;

  return (
    <div
      className={`${RAIL_SURFACE_CLASS} flex flex-shrink-0 flex-col gap-1 border-b px-2 py-1 ${railHeight} lg:flex-row lg:items-stretch lg:gap-0 lg:px-0 lg:py-0 ${RAIL_HAIRLINE_CLASS} ${className}`}
      data-testid="tactical-turn-rail"
      data-floating-roster={rosterOnly || undefined}
      data-map-fit-inset={rosterOnly ? '' : undefined}
      data-phase={phase}
      role="region"
      aria-label={`Turn ${turn} — ${phaseLabel} phase activation rail`}
    >
      {/* On small screens keep the phase and action groups intact if they wrap. */}
      {!rosterOnly && (
        <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-x-1 gap-y-1 lg:contents">
          <div
            className="flex min-w-0 flex-[1_1_auto] items-center gap-1.5 lg:flex-none lg:gap-2 lg:pr-3"
            data-testid="rail-header-status"
          >
            {/* Phase colour survives as a thin stripe, not a full-band fill. */}
            <span
              className={`${phaseStripe} h-9 w-[3px] flex-shrink-0 rounded-full lg:h-auto lg:self-stretch lg:rounded-none`}
              aria-hidden="true"
              data-testid="rail-phase-stripe"
            />
            <div className="flex min-w-0 flex-col leading-tight">
              <div className="flex items-baseline gap-2 whitespace-nowrap">
                <span
                  className="text-tactical-text-muted text-[10px] font-semibold tracking-[0.1em] uppercase tabular-nums"
                  data-testid="turn-number"
                >
                  Round {turn}
                </span>
                {(shellMode === 'combat' || shellMode === 'gm') && (
                  <BlockerBadge
                    count={projection.blockers.length}
                    phase={phase}
                  />
                )}
              </div>
              {/* `phase-name` testid preserved from PhaseBanner (smoke + SR contract). */}
              <span
                className="text-tactical-text-strong text-[13px] font-bold tracking-[0.03em] whitespace-nowrap uppercase sm:text-[15px]"
                data-testid="phase-name"
                title={phaseHelp}
                aria-description={phaseHelp}
              >
                {phaseLabel}
              </span>
            </div>
            {goal && (
              <div className="text-tactical-text-muted flex flex-col text-[11px] font-medium whitespace-nowrap">
                <span data-testid="battle-goal" title={goal.detail}>
                  {goal.label}
                </span>
                {goal.standing && (
                  <span
                    className="text-tactical-text-strong tabular-nums"
                    data-testid="battle-standing"
                  >
                    {goal.standing}
                  </span>
                )}
              </div>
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
            className="ml-auto flex flex-wrap justify-end gap-1.5 lg:contents"
            data-testid="rail-header-actions"
          >
            {passControl && <PassActivation control={passControl} />}
            {phaseAdvanceControl && (
              <PhaseAdvanceControl
                key={`${turn}-${phase}-${phaseAdvanceControl.label}`}
                control={phaseAdvanceControl}
                compact={!!passControl && phaseAdvanceControl.disabled}
                className={`lg:order-last lg:border-l lg:px-2 ${RAIL_HAIRLINE_CLASS}`}
              />
            )}
            {/* Mobile drawer toggle (preserved from PhaseBanner) */}
            {drawer && (
              <button
                type="button"
                onClick={drawer.onToggleDrawer}
                className="border-tactical-border-strong text-tactical-text hover:bg-tactical-surface-hover focus-visible:outline-tactical-text-strong flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[3px] border !px-0 text-xs font-semibold tracking-wide uppercase focus-visible:outline focus-visible:outline-2 lg:hidden"
                data-testid="record-sheet-drawer-toggle"
                title={drawer.isDrawerOpen ? 'Close Sheet' : 'Record Sheet'}
                aria-label={
                  drawer.isDrawerOpen ? 'Close Sheet' : 'Record Sheet'
                }
                aria-expanded={drawer.isDrawerOpen}
                aria-controls="record-sheet-drawer"
              >
                <AppIcon
                  name={drawer.isDrawerOpen ? 'close' : 'document'}
                  className="h-5 w-5"
                />
              </button>
            )}
          </div>
        </div>
      )}
      {/* Force roster: stacked rows on phones, side by side when space permits. */}
      <div
        className={`sm:divide-tactical-border lg:border-tactical-border grid w-full min-w-0 gap-1 sm:gap-0 sm:divide-x lg:h-full lg:flex-1 lg:border-l ${stripColumns}`}
        data-testid="rail-token-strip"
        aria-label="Unit activation order"
      >
        {forces.map((force) => (
          <ForceGroup
            key={force.id}
            id={force.id}
            tone={force.tone}
            colorClass={force.colorClass}
            note={force.note}
            label={`${force.name} Force`}
            units={force.units}
            renderUnit={(unit) => renderToken(unit, force.tone)}
          />
        ))}
        {unassignedUnits.length > 0 && (
          <ForceGroup
            id="unassigned"
            tone="unassigned"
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
