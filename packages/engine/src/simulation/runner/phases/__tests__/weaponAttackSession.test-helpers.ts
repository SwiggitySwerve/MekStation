/** Adapted units and a weapon-phase InteractiveSession that holds them. */

import type { IAdaptedUnit } from '@/engine/types';
import type {
  IAttackDeclaredPayload,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';

import type { IWeapon } from '../../../ai/types';

import { createMinimalUnitState } from '../../SimulationRunnerSupport';

export const MEDIUM_LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  ammoPerTon: 0,
  destroyed: false,
  location: 'right_torso',
};

export function makeAdaptedMech(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
  weapons: readonly IWeapon[] = [MEDIUM_LASER],
): IAdaptedUnit {
  return {
    ...createMinimalUnitState(id, side, position),
    facing,
    secondaryFacing: facing,
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 10,
    tonnage: 50,
    weapons: [...weapons],
    armor: {
      center_torso: 20,
      right_torso: 15,
      left_torso: 15,
      head: 9,
      left_leg: 14,
      right_leg: 14,
    },
    structure: {
      center_torso: 16,
      right_torso: 12,
      left_torso: 12,
      head: 3,
      left_leg: 12,
      right_leg: 12,
    },
    unitType: UnitType.BATTLEMECH,
  };
}

export function makeAdaptedHovercraft(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
): IAdaptedUnit {
  const vehicleArmor: Record<string, number> = {
    [VehicleLocation.FRONT]: 30,
    [VehicleLocation.LEFT]: 20,
    [VehicleLocation.RIGHT]: 20,
    [VehicleLocation.REAR]: 15,
    [VehicleLocation.TURRET]: 25,
  };
  const vehicleStructure: Record<string, number> = {
    [VehicleLocation.FRONT]: 6,
    [VehicleLocation.LEFT]: 6,
    [VehicleLocation.RIGHT]: 6,
    [VehicleLocation.REAR]: 6,
    [VehicleLocation.TURRET]: 6,
  };
  return {
    ...createMinimalUnitState(id, side, position),
    facing,
    secondaryFacing: facing,
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 0,
    tonnage: 60,
    weapons: [MEDIUM_LASER],
    armor: { front: 30, left: 20, right: 20, rear: 15, turret: 25 },
    structure: { front: 6, left: 6, right: 6, rear: 6, turret: 6 },
    unitType: UnitType.VEHICLE,
    vehicleInit: {
      motionType: GroundMotionType.HOVER,
      originalCruiseMP: 4,
      armor: vehicleArmor,
      structure: vehicleStructure,
    },
  };
}

/**
 * A session in the weapon phase. Each unit ends movement on its own hex and
 * facing, unless `moves` sends it elsewhere.
 */
export function sessionOf(
  grid: IHexGrid,
  players: readonly IAdaptedUnit[],
  opponents: readonly IAdaptedUnit[],
  options: {
    readonly optionalRules?: readonly string[];
    readonly moves?: Readonly<
      Record<
        string,
        {
          readonly to: IHexCoordinate;
          readonly facing: Facing;
          /** The hexes an aircraft flew over, at altitude 2, facing `facing`. */
          readonly flightPath: readonly IHexCoordinate[];
        }
      >
    >;
    /** Wounds the first player unit takes during movement. */
    readonly attackerWounds?: number;
    /** The first opponent unit attempts to go hull down. */
    readonly targetHullDown?: boolean;
  } = {},
): InteractiveSession {
  const units = [...players, ...opponents];
  const gameUnits: readonly IGameUnit[] = units.map((unit) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: 'hunchback-hbk-4g',
    pilotRef: `pilot-${unit.id}`,
    gunnery: 4,
    piloting: 5,
    unitType: unit.unitType as UnitType | undefined,
    vehicleInit: unit.vehicleInit,
    aerospaceInit: unit.aerospaceInit,
  }));
  const session = new InteractiveSession(
    grid.config.radius,
    10,
    new SeededRandom(42),
    grid,
    [...players],
    [...opponents],
    gameUnits,
    undefined,
    () => 3,
    options.optionalRules ? [...options.optionalRules] : [],
    ['elimination'],
    42,
  );
  session.advancePhase();

  for (const unit of units) {
    const move = options.moves?.[unit.id];
    const to = move?.to ?? unit.position;
    const facing = move?.facing ?? unit.facing;
    const hullDown =
      options.targetHullDown === true && unit.id === opponents[0]?.id;
    const beforeMove = session.getSession();
    session.appendEvent(
      createMovementDeclaredEvent(
        beforeMove.id,
        beforeMove.events.length,
        1,
        unit.id,
        beforeMove.currentState.units[unit.id]!.position,
        to,
        facing,
        MovementType.Stationary,
        0,
        0,
        move?.flightPath ?? [to],
        {
          hexesMoved: 0,
          ...(hullDown ? { hullDownEntryAttempt: true } : {}),
          ...(move
            ? {
                flight: {
                  facings: move.flightPath.map(() => facing),
                  altitude: 2,
                  velocity: 4,
                  straightHexes: move.flightPath.length - 1,
                  thrustInOneHex: 0,
                },
              }
            : {}),
        },
      ),
    );
    const beforeLock = session.getSession();
    session.appendEvent(
      createMovementLockedEvent(
        beforeLock.id,
        beforeLock.events.length,
        1,
        unit.id,
      ),
    );
  }

  if ((options.attackerWounds ?? 0) > 0) {
    const beforeHit = session.getSession();
    session.appendEvent(
      createPilotHitEvent(
        beforeHit.id,
        beforeHit.events.length,
        1,
        GamePhase.Movement,
        players[0]!.id,
        options.attackerWounds!,
        options.attackerWounds!,
        'head_hit',
        true,
        true,
      ),
    );
  }

  session.advancePhase();
  return session;
}

export function declaredAttackPayload(
  session: InteractiveSession,
): IAttackDeclaredPayload {
  const event = [...session.getSession().events]
    .reverse()
    .find((entry) => entry.type === GameEventType.AttackDeclared);
  expect(event).toBeDefined();
  return event!.payload as IAttackDeclaredPayload;
}
