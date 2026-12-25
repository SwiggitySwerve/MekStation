/**
 * A roof too weak for the unit that jumps or skids onto it (MegaMek 48fcb2f64
 * MovePathHandler.java:1650, TWGameManager.java:5345,
 * BuildingCollapseHandler.java:200-478). The
 * building comes down on everyone in the hex, and a 'Mech falls from the roof to
 * the ground, on whoever is below. Nothing is rolled to prevent it.
 */
import {
  GamePhase,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  PSRTrigger,
} from '@/types/gameplay';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import type { D6Roller } from './diceTypes';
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
import { appendUnitFall, type IUnitFall, pilotingTargetFor } from './unitFall';

/** Damage of a collapse that makes the pilot's own roll 1 harder (`:462`). */
const HEAVY_COLLAPSE = 20;

/** The unit on the roof, and the board before the roof broke. */
interface IUnderUnit {
  readonly unitId: string;
  readonly hex: IHexCoordinate;
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
}

interface IBrokenRoof {
  readonly session: IGameSession;
  /** How far the unit on it comes down. */
  readonly floors: number;
  /** What the building bore when the phase began. */
  readonly constructionFactor: number;
}

/** Bring the building down on the unit on its roof and everyone below. */
export function breakRoof(
  session: IGameSession,
  { unitId, hex, d6Roller, ...under }: IUnderUnit,
): IBrokenRoof | undefined {
  const grid = effectiveSessionGrid(session, under.grid) ?? under.grid;
  const building = standingBuildingOf(grid.hexes.get(coordToKey(hex))?.terrain);
  if (!building) return undefined;
  const { turn } = session.currentState;
  const phase = GamePhase.Movement;
  const floors = building.level;
  const change = computeBuildingDamageTerrainChange({
    grid,
    coord: hex,
    damage: building.constructionFactor,
    attackerId: unitId,
  });
  if (!change) return undefined;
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
  return { session: crushed, floors, constructionFactor };
}

/** The fall of a 'Mech that was on the roof, down to the ground. */
export function fallWithRoof(
  { session, floors, constructionFactor }: IBrokenRoof,
  { unitId, hex, d6Roller, ...under }: IUnderUnit,
): IUnitFall {
  const unit = session.currentState.units[unitId]!;
  const entry = session.units.find(({ id }) => id === unitId);
  const grid = effectiveSessionGrid(session, under.grid) ?? under.grid;
  const reason = 'Building collapse';
  const reasonCode = PSRTrigger.BuildingCollapse;
  return {
    unitId,
    pilotingTarget: pilotingTargetFor(
      unit,
      entry?.piloting ?? unit.piloting ?? 5,
      {
        entityId: unitId,
        reason,
        reasonCode,
        additionalModifier:
          Math.ceil(constructionFactor / 10) >= HEAVY_COLLAPSE ? 1 : 0,
        triggerSource: reasonCode,
      },
      session.config.optionalRules,
      // The ground without the building, which is gone by now (`:461`).
      { grid, hex },
    ),
    drop: { height: floors },
    d6Roller,
    grid,
    reason,
    reasonCode,
  };
}

export function landOnWeakRoof(
  session: IGameSession,
  { step, move }: Omit<IMidMoveCheck, 'psr'>,
): IMidMoveCheckResult {
  const { d6Roller, declared, grid } = move;
  const { unitId } = declared;
  const hex = declared.to;
  const under = { unitId, hex, grid, d6Roller };
  const broken = breakRoof(session, under);
  if (!broken) return { session };
  const crushed = broken.session;
  const unit = crushed.currentState.units[unitId];
  const entry = crushed.units.find(({ id }) => id === unitId);
  if (
    !unit ||
    unit.destroyed ||
    !isBattleMechLikeUnitType(unit.unitType ?? entry?.unitType)
  )
    return { session: crushed };

  const stop = stopWhereMet(move, step, {
    cause: 'fall',
    from: hex,
    at: hex,
    height: broken.floors,
  });
  const fallen = appendUnitFall(stop.beforeFailure(crushed), {
    ...fallWithRoof(broken, under),
    ...stop.fallOverride(),
  });
  return { session: stop.settled(fallen), ended: stop.ended() };
}
