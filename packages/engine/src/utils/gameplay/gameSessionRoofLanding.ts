/**
 * A jump that ends on a roof too weak for the unit (MegaMek 48fcb2f64
 * MovePathHandler.java:1650, BuildingCollapseHandler.java:200-478). The
 * building comes down on everyone in the hex, and a 'Mech falls from the roof to
 * the ground, on whoever is below. Nothing is rolled to prevent it.
 */
import { GamePhase, PSRTrigger, type IGameSession } from '@/types/gameplay';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import type {
  IMidMoveCheck,
  IMidMoveCheckResult,
} from './gameSessionMidMoveChecks';

import { fallOnUnitsIn } from './buildingCollapse';
import { phaseStartTerrain, standingBuildingOf } from './buildingShelter';
import { computeBuildingDamageTerrainChange } from './damageableCover';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { stopWhereMet } from './gameSessionMoveStop';
import { coordToKey } from './hexMath';
import { effectiveSessionGrid } from './sessionTerrain';
import { appendUnitFall, pilotingTargetFor } from './unitFall';

/** Damage of a collapse that makes the pilot's own roll 1 harder (`:462`). */
const HEAVY_COLLAPSE = 20;

export function landOnWeakRoof(
  session: IGameSession,
  { step, move }: Omit<IMidMoveCheck, 'psr'>,
): IMidMoveCheckResult {
  const { d6Roller, declared } = move;
  const { unitId } = declared;
  const hex = declared.to;
  const grid = effectiveSessionGrid(session, move.grid) ?? move.grid;
  const building = standingBuildingOf(grid.hexes.get(coordToKey(hex))?.terrain);
  if (!building) return { session };
  const { turn } = session.currentState;
  const phase = GamePhase.Movement;
  const floors = building.level;
  const change = computeBuildingDamageTerrainChange({
    grid,
    coord: hex,
    damage: building.constructionFactor,
    attackerId: unitId,
  });
  if (!change) return { session };
  const before = standingBuildingOf(
    phaseStartTerrain(
      { events: session.events, turn, phase, board: grid },
      hex,
    ),
  );
  const constructionFactor =
    before?.constructionFactor ?? building.constructionFactor;
  const crushed = fallOnUnitsIn(
    appendEvent(
      session,
      createTerrainChangedEvent(
        session.id,
        session.events.length,
        turn,
        phase,
        change,
      ),
    ),
    { hex, constructionFactor, floors },
    { d6Roller, grid, passing: unitId, onRoof: true },
  );
  const unit = crushed.currentState.units[unitId];
  const entry = crushed.units.find(({ id }) => id === unitId);
  if (
    !unit ||
    unit.destroyed ||
    !isBattleMechLikeUnitType(unit.unitType ?? entry?.unitType)
  )
    return { session: crushed };

  const reason = 'Building collapse';
  const reasonCode = PSRTrigger.BuildingCollapse;
  const stop = stopWhereMet(move, step, {
    cause: 'fall',
    from: hex,
    at: hex,
    height: floors,
  });
  const fallen = appendUnitFall(stop.beforeFailure(crushed), {
    unitId,
    pilotingTarget: pilotingTargetFor(
      unit,
      unit.piloting ?? entry?.piloting ?? 5,
      {
        entityId: unitId,
        reason,
        reasonCode,
        additionalModifier:
          Math.ceil(constructionFactor / 10) >= HEAVY_COLLAPSE ? 1 : 0,
        triggerSource: reasonCode,
      },
      crushed.config.optionalRules,
      // The ground without the building, which is gone by now (`:461`).
      { grid: effectiveSessionGrid(crushed, move.grid), hex },
    ),
    drop: { height: floors },
    ...stop.fallOverride(),
    d6Roller,
    grid,
    reason,
    reasonCode,
  });
  return { session: stop.settled(fallen), ended: stop.ended() };
}
