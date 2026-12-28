/**
 * The end of movement for a unit that keeps no heat and stands in a fire. The
 * one owner for a player's battle and the simulator. Rules and limits:
 * hexFire.RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  IGameCreatedPayload,
  IGameUnit,
  IHexGrid,
  IUnitGameState,
  UnitDestroyedCause,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GameEventType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { INativeHitEventWriter } from './nativeAttackHitEvents';

import { criticalRollModifier } from './criticalHitResolution/criticalRollModifier';
import { type D6Roller, roll2d6 } from './diceTypes';
import { firesEntered } from './fireCrossing';
import { createPSRResolvedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { burnProtoMech } from './gameSessionProtoMechAttackResolution';
import {
  emitLocationDamage,
  mapVehicleDestructionCause,
} from './gameSessionVehicleAttackResolution';
import { resolveVehicleCriticalRoll } from './gameSessionVehicleCriticalResolution';
import { firesCanStart, isBurning } from './hexFire';
import { buildNativeDamageBatch } from './nativeAttackHitEvents';
import { effectiveSessionGrid, terrainFeaturesAt } from './sessionTerrain';
import { rerollWithEdge } from './spaModifiers/edgeTriggers';
import { getUnitLifecycle } from './unitOperability';

/** The 2d6 a unit needs to come through a fire unharmed. */
const SAFE_FROM_FIRE = 8;

/** Names the roll in the event of a point of Edge spent on it. */
export const FIRE_CHECK_REASON = 'Burning hex';

/** Whether a fire can harm the unit: 'Mechs take heat instead. */
export function canBurn(unit: IUnitGameState): boolean {
  if (unit.isAirborne || getUnitLifecycle(unit).standing.kind !== 'onField')
    return false;
  const combat = unit.combatState;
  if (combat?.kind === 'squad')
    return !combat.state.fireResistant && !combat.state.swarmingUnitId;
  if (combat?.kind === 'platoon' || combat?.kind === 'proto') return true;
  return (
    combat?.kind === 'vehicle' &&
    !(
      combat.state.motionType === GroundMotionType.VTOL &&
      (combat.state.altitude ?? 0) > 1
    )
  );
}

/** A critical on the front at -2, none of it for a support vehicle. The fire
 * makes the roll itself (TWGameManager.java:17645), so what the vehicle
 * itself adds to every other critical roll is taken off again. */
function burnVehicle(
  unit: IUnitGameState,
  definition: IGameUnit | undefined,
  d6Roller: D6Roller,
  output: INativeHitEventWriter,
): UnitDestroyedCause | undefined {
  if (unit.combatState?.kind !== 'vehicle') return undefined;
  const unitType = definition?.unitType ?? unit.unitType;
  const { vehicle } = resolveVehicleCriticalRoll(
    {
      output,
      targetDefinition: definition,
      targetId: unit.id,
      location: VehicleLocation.FRONT,
      targetState: unit,
      d6Roller,
      emitDamage: (damaged) =>
        emitLocationDamage(
          { attackerId: unit.id, targetId: unit.id },
          [damaged],
          output,
        ),
    },
    unit.combatState.state,
    (unitType === UnitType.SUPPORT_VEHICLE ? 0 : -2) -
      criticalRollModifier(
        { ...unit, armor: unit.combatState.state.armor },
        VehicleLocation.FRONT,
      ),
  );
  return vehicle.destroyed
    ? mapVehicleDestructionCause(vehicle.destructionCause)
    : undefined;
}

/** One failed roll: a vehicle's critical, a ProtoMech's location, or the end of
 * an infantry unit. */
function burnOnce<Log extends ICombatLog>(
  log: Log,
  id: string,
  unit: IUnitGameState,
  definition: IGameUnit | undefined,
  d6: D6Roller,
): Log {
  const { turn, phase } = log.currentState;
  return buildNativeDamageBatch(
    {
      gameId: log.id,
      turn,
      phase,
      history: log.events,
      targetId: id,
      attackerId: id,
    },
    (output) => {
      if (unit.combatState?.kind === 'vehicle')
        return burnVehicle(unit, definition, d6, output);
      if (unit.combatState?.kind === 'proto')
        return burnProtoMech(
          {
            targetId: id,
            attackerId: id,
            targetState: unit,
            d6Roller: d6,
            diceRoller: () => roll2d6(d6),
          },
          unit.combatState.state,
          output,
        );
      return 'fire';
    },
  )
    .map((event) => ({ ...event, phase }))
    .reduce(appendEvent, log);
}

/** Only the roll that Edge paid for is an event: it takes the point. */
function appendFireReroll<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  reroll: NonNullable<ReturnType<typeof rerollWithEdge>> & {
    readonly passed: boolean;
  },
): Log {
  const { turn, phase } = log.currentState;
  return appendEvent(
    log,
    createPSRResolvedEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn,
      phase,
      unitId,
      targetNumber: SAFE_FROM_FIRE,
      modifiers: 0,
      reason: FIRE_CHECK_REASON,
      edgeReroll: true,
      ...reroll,
    }),
  );
}

/**
 * Each vehicle, ProtoMech and infantry unit rolls 2d6 for every burning hex it walked into
 * and once more where it stands (`doFlamingDamage`, TWGameManager.java:17570-
 * 17690, called from MovePathHandler.java:3990-4010 and `checkForFlamingDamage`,
 * :17950-17973). On less than 8 a vehicle takes a critical, a ProtoMech loses a
 * location and an infantry unit burns up; a point of Edge rolls once more
 * (`applyFlamingDamageEdge`, :17517-17535).
 */
export function burnUnitsInFire<Log extends ICombatLog>(
  log: Log,
  d6: D6Roller,
  grid: IHexGrid | undefined,
): Log {
  if (!firesCanStart(log.config.optionalRules)) return log;
  const board = effectiveSessionGrid(log, grid);
  const created = log.events.find(
    (event) => event.type === GameEventType.GameCreated,
  )?.payload as IGameCreatedPayload | undefined;
  const moves = log.events.filter(({ turn }) => turn === log.currentState.turn);
  let next = log;
  for (const id of Object.keys(log.currentState.units)) {
    const placed = log.currentState.units[id];
    const standing =
      placed && isBurning(terrainFeaturesAt(board, placed.position)) ? 1 : 0;
    const rolls = standing + firesEntered(moves, id, board);
    for (let roll = 0; roll < rolls; roll++) {
      const unit = next.currentState.units[id];
      if (!unit || !canBurn(unit)) break;
      if (d6() + d6() >= SAFE_FROM_FIRE) continue;
      const again = rerollWithEdge(unit, 'edge_when_fire', d6);
      if (again) {
        const passed = again.roll >= SAFE_FROM_FIRE;
        next = appendFireReroll(next, id, { ...again, passed });
        if (passed) continue;
      }
      const definition = created?.units.find((each) => each.id === id);
      // Read again: the reroll took a point of Edge off the unit.
      const spent = next.currentState.units[id]!;
      next = burnOnce(next, id, spent, definition, d6);
    }
  }
  return next;
}
