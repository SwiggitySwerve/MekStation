/**
 * TacticalTurnRail
 *
 * The activation order of the current phase: one group of unit cells per
 * force, then the morale of each. It is a panel of its own beside the board,
 * which already has the phase and the action to advance it.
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
import { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';

import type {
  IRailUnit,
  TacticalTurnRailProps,
} from './TacticalTurnRail.types';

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
    default:
      return 'bg-surface-raised';
  }
}

export function TacticalTurnRail({
  projection,
  gameUnits,
  unitStates,
  shellMode,
  playerSide,
  turn,
  phase,
  stageLabel,
  isHiddenFromViewer,
  selectedUnitId,
  onUnitSelect,
  onInspectDestroyed,
  battleMorale,
  className = '',
}: TacticalTurnRailProps): React.ReactElement {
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
        playedBy: gameUnit?.playedBy,
        prone: !hidden && unitStates[unitId]?.prone === true,
      };
    });
  }, [projection, gameUnits, unitStates, isHiddenFromViewer]);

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
        onClick={
          unit.status === 'destroyed' ? onInspectDestroyed : onUnitSelect
        }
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
      data-floating-roster
      data-map-fit-inset=""
      data-phase={phase}
      role="region"
      aria-label={`Turn ${turn} — ${phaseLabel} phase activation rail`}
    >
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

      {moraleReadout}
    </div>
  );
}
