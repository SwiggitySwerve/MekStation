/** One list for pending units and side inspection. Selecting a row only
 * focuses or inspects it. The engine owns the active unit. */
import React, { useMemo } from 'react';

import { getPhaseRailLabel } from '@/components/gameplay/EventLogDisplay.helpers';
import { battleSides } from '@/utils/gameplay/battleSides';

import type { ForceTone } from './TacticalTurnRail.tokens';
import type {
  IRailUnit,
  TacticalTurnRailProps,
} from './TacticalTurnRail.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleTurnList } from './BattleTurnList';
import { railForces } from './TacticalTurnRail.forces';
import { shortUnitLabels } from './TacticalTurnRail.labels';
import {
  pendingUnitIds,
  deriveHiddenUnitStatus,
  deriveUnitStatus,
} from './TacticalTurnRail.status';
import { RailToken } from './TacticalTurnRail.token';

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

  const railUnits: IRailUnit[] = useMemo(() => {
    const unitMap = new Map(gameUnits.map((u) => [u.id, u]));
    // Duplicate names retain their numbers when initiative changes.
    const roster = new Set(projection.initiativeOrder);
    const shortNames = shortUnitLabels(
      gameUnits.filter((unit) => roster.has(unit.id)),
      'pill',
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
  const battle = useBattleSurface();
  const label = `Round ${turn} — ${phaseLabel} phase activation rail`;

  return (
    <BattleTurnList
      shown={!battle || battle.panel === 'roster'}
      label={label}
      className={className}
      projection={projection}
      forces={forces}
      unassigned={unassignedUnits}
      renderToken={renderToken}
      battleMorale={battleMorale}
      pendingIds={
        battle?.finished
          ? []
          : pendingUnitIds(projection, isHiddenFromViewer, unitStates)
      }
    />
  );
}
