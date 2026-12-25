/**
 * What the suicide implants of a crew do to its own unit: they reach nobody
 * else (MegaMek 48fcb2f64 TWGameManager.java:14161-14296). The crew dies last
 * here, because nothing more is rolled for a unit it has lost.
 */
import type {
  ICombatLog,
  IUnitGameState,
  VehicleArmorLocation,
} from '@/types/gameplay';

import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';

import type { D6Roller } from './diceTypes';
import type { INativeHitEventWriter } from './nativeAttackHitEvents';

import { PILOT_DEATH_WOUND_THRESHOLD } from './damage/constants';
import {
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createPilotHitEvent,
} from './gameEvents';
import { emitAerospaceDamage } from './gameSessionAerospaceAttackResolution';
import { appendUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import {
  emitLocationDamage,
  mapVehicleDestructionCause,
} from './gameSessionVehicleAttackResolution';
import {
  resolveVehicleCriticalIfTriggered,
  resolveVehicleCriticalRoll,
} from './gameSessionVehicleCriticalResolution';
import { buildNativeDamageBatch } from './nativeAttackHitEvents';
import { applyVehicleDamageToLocation } from './vehicleDamage';

/** The crew is dead, and its unit is out of the battle. */
export function appendCrewKilledByImplants<Log extends ICombatLog>(
  log: Log,
  unitId: string,
): Log {
  const { turn, phase, units } = log.currentState;
  const wounds = units[unitId]?.pilotWounds ?? 0;
  const dead = appendEvent(
    log,
    createPilotHitEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn,
      phase,
      unitId,
      wounds: Math.max(0, PILOT_DEATH_WOUND_THRESHOLD - wounds),
      totalWounds: Math.max(PILOT_DEATH_WOUND_THRESHOLD, wounds),
      source: 'suicide_implants',
      consciousnessCheckRequired: false,
    }),
  );
  return appendUnitDestroyedEvent(dead, {
    turn,
    phase,
    unitId,
    cause: 'pilot_death',
  });
}

/** A point of the head's structure, and a critical roll for it and one more. */
function hurtMek<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  d6Roller: D6Roller,
): Log {
  const { turn, phase } = log.currentState;
  const context = { gameId: log.id, turn, phase, unitId: unit.id };
  const structure = unit.structure.head ?? 0;
  if (structure <= 0) return log;
  const hurt = appendEvent(
    log,
    createDamageAppliedEvent({
      ...context,
      sequence: log.events.length,
      sourceUnitId: unit.id,
      location: 'head',
      damage: 1,
      armorRemaining: unit.armor.head ?? 0,
      structureRemaining: structure - 1,
      locationDestroyed: structure === 1,
    }),
  );
  if (structure === 1)
    return appendEvent(
      hurt,
      createLocationDestroyedEvent({
        ...context,
        sequence: hurt.events.length,
        location: 'head',
      }),
    );
  return appendPhysicalCriticalChecks(hurt, {
    unitId: unit.id,
    sourceUnitId: unit.id,
    locations: ['head', 'head'],
    d6Roller,
    phase,
  });
}

/** The same at every location of a vehicle that has structure. */
function hurtVehicle(
  log: ICombatLog,
  target: IUnitGameState,
  d6Roller: D6Roller,
  output: INativeHitEventWriter,
): 'damage' | 'ammo_explosion' | 'engine_destroyed' | undefined {
  if (target.combatState?.kind !== 'vehicle') return undefined;
  let vehicle = target.combatState.state;
  let unit = target;
  const blow = { attackerId: target.id, targetId: target.id };
  const inside = Object.entries(vehicle.structure).flatMap(([location, left]) =>
    (left ?? 0) > 0 ? [location as VehicleArmorLocation] : [],
  );
  for (const location of inside) {
    if (vehicle.destroyed) break;
    const struck = applyVehicleDamageToLocation(
      vehicle,
      location,
      1,
      undefined,
      true,
    );
    emitLocationDamage(blow, [struck.result], output);
    if (struck.result.destroyed) return 'damage';
    const roll = {
      output,
      targetDefinition: log.units?.find(({ id }) => id === target.id),
      targetId: target.id,
      location,
      d6Roller,
      emitDamage: (damage: typeof struck.result) =>
        emitLocationDamage(blow, [damage], output),
    };
    const first = resolveVehicleCriticalIfTriggered({
      ...roll,
      targetState: unit,
      hitLocation: {
        dice: [0, 0],
        roll: 0,
        direction: 'front',
        location: 'front',
        isTAC: false,
      },
      damageResult: {
        state: struck.state,
        locationDamages: [struck.result],
        unitDestroyed: false,
      },
    });
    ({ vehicle, unit } = resolveVehicleCriticalRoll(
      { ...roll, targetState: first.unit },
      first.vehicle,
      0,
    ));
  }
  return vehicle.destroyed
    ? mapVehicleDestructionCause(vehicle.destructionCause)
    : undefined;
}

/**
 * Set off the crew's implants. An aircraft loses a point off its nose. The
 * critical MegaMek rolls there strikes what an earlier hit left it, which no
 * battle here records, so none is rolled.
 */
export function detonateCrew<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  d6Roller: D6Roller,
): Log {
  const combat = unit.combatState;
  if (combat?.kind !== 'vehicle' && combat?.kind !== 'aero')
    return appendCrewKilledByImplants(hurtMek(log, unit, d6Roller), unit.id);
  const { turn, phase } = log.currentState;
  const events = buildNativeDamageBatch(
    {
      gameId: log.id,
      turn,
      phase,
      history: log.events,
      targetId: unit.id,
      attackerId: unit.id,
    },
    (output) =>
      combat.kind === 'vehicle'
        ? hurtVehicle(log, unit, d6Roller, output)
        : emitAerospaceDamage(
            {
              unitId: unit.id,
              sourceUnitId: unit.id,
              state: combat.state,
              arc: AerospaceArc.NOSE,
              damage: 1,
              unit,
              diceRoller: d6Roller,
            },
            output,
          ),
  );
  return appendCrewKilledByImplants(events.reduce(appendEvent, log), unit.id);
}
