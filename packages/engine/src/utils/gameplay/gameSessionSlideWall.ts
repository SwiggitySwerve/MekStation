/**
 * A slide into the wall of a building (MegaMek 48fcb2f64
 * TWGameManager.java:5253-5335; for a flyer AirborneVehicleCrashHandler.java:
 * 192-243): both are struck, the infantry inside is harmed, and a building left
 * with nothing falls at once.
 */
import {
  type Facing,
  FiringArc,
  GamePhase,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { ISlideBattle } from './gameSessionSlideBattle';
import type { SlideConsequence } from './movement/skidSlide';

import { harmInfantryInBuilding } from './buildingCollapse';
import { computeBuildingDamageTerrainChange } from './damageableCover';
import { struckInGroupsEvents } from './fallOnUnit';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { fallIfBroken } from './gameSessionForcedWall';
import { slideChargeDamage } from './gameSessionSlideCharge';
import { arcToward, slideKindOf } from './gameSessionSlideUnits';
import { hexNeighbor } from './hexMath';
import { effectiveSessionGrid } from './sessionTerrain';

const VEHICLE_SIDES = [
  FiringArc.Front,
  FiringArc.Left,
  FiringArc.Left,
  FiringArc.Rear,
  FiringArc.Right,
  FiringArc.Right,
] as const;

/** The side a vehicle hits something with when it slides in `direction`. */
export function vehicleSideToward(
  unit: IUnitGameState,
  direction: Facing,
): (typeof VEHICLE_SIDES)[number] {
  return itemAt(VEHICLE_SIDES, (unit.facing - direction + 6) % 6);
}

/** Record what a slide into a wall does to the building, those in it and itself. */
export function strikeWall(
  session: IGameSession,
  battle: ISlideBattle,
  wall: Extract<SlideConsequence, { type: 'wall' }>,
  direction: Facing,
): IGameSession {
  const { unitId, d6Roller } = battle;
  const { hex, damage, flying } = wall;
  const phase = GamePhase.Movement;
  // What an earlier hex of the same slide changed is on this board.
  const grid = effectiveSessionGrid(session, battle.grid) ?? battle.grid;
  const unit = session.currentState.units[unitId];
  if (!unit || unit.destroyed) return session;

  let current = session;
  if (!wall.spent) {
    const change = computeBuildingDamageTerrainChange({
      grid,
      coord: hex,
      damage,
      attackerId: unitId,
    });
    if (change) {
      current = appendEvent(
        current,
        createTerrainChangedEvent(
          current.id,
          current.events.length,
          current.currentState.turn,
          phase,
          change,
        ),
      );
    }
    const from = hexNeighbor(hex, ((direction + 3) % 6) as Facing);
    current = struckInGroupsEvents(
      current,
      {
        targetId: unitId,
        sourceId: unitId,
        // One blow, by its own weight.
        groups: [slideChargeDamage(session, unit, unit, 0).toSlider],
        arc:
          slideKindOf(unit) === 'vehicle'
            ? vehicleSideToward(unit, direction)
            : arcToward({ ...unit, position: from }, hex),
        table: 'normal',
      },
      { d6Roller, grid },
    ).reduce(appendEvent, current);
  }
  if (!flying) {
    current = harmInfantryInBuilding(
      current,
      {
        hex,
        attackerId: unitId,
        damage,
        weaponId: 'wall',
        weaponName: 'Wall',
        board: grid,
        breaksIn: true,
      },
      d6Roller,
    );
  }
  return fallIfBroken(current, session.events.length, {
    ...(flying ? {} : { passing: unitId }),
    grid,
    d6Roller,
    phase,
  });
}
