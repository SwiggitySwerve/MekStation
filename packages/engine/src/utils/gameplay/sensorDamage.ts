/**
 * What destroyed sensors do to a unit's weapon attacks: the one owner for the
 * to-hit number, the declaration check and the simulator.
 *
 * MegaMek 48fcb2f64: Compute.java:2596-2612 and ComputeToHitIsImpossible.java:
 * 396-414 for a 'Mech, ComputeAttackerToHitMods.java:364 and Tank.CRIT_SENSOR
 * for a vehicle. A ProtoMech's head hits only shorten its range
 * (`protomech/sensorRestrictions.ts`).
 */
import type { IUnitGameState } from '@/types/gameplay';

import { CockpitType } from '@/types/construction/CockpitType';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { isRepresentedVehicleAttacker } from './hullDownRestrictions';
import { effectiveSensorHits } from './protomech/sensorRestrictions';

const VEHICLE_SENSOR_HITS = 4;

export interface ISensorFacts {
  readonly unitType?: string;
  readonly combatStateKind?: string;
  readonly cockpitType?: string;
  readonly hasIndustrialStructure?: boolean;
  readonly dualCockpitGunner?: boolean;
  readonly sensorHits?: number;
}

interface ISensorDamage {
  readonly hits: number;
  /** Added to every weapon attack; Infinity once the unit cannot fire. */
  readonly toHitModifier: number;
}

/** Destroyed sensor slots, in one location or in the whole unit. */
export function destroyedSensorSlots(
  unit: Pick<IUnitGameState, 'criticalSlotManifest' | 'destroyedLocations'>,
  only?: string,
): number {
  return Object.entries(unit.criticalSlotManifest ?? {})
    .filter(([location]) => only === undefined || location === only)
    .reduce((count, [location, slots]) => {
      // A location that is gone took its sensors with it.
      const gone = unit.destroyedLocations?.includes(location) ?? false;
      return (
        count +
        slots.filter(
          (slot) => slot.componentType === 'sensor' && (gone || slot.destroyed),
        ).length
      );
    }, 0);
}

/** The sensor hits a unit in battle carries. */
export function unitSensorHits(unit: IUnitGameState): number {
  return Math.max(effectiveSensorHits(unit), destroyedSensorSlots(unit));
}

export function sensorDamage(unit: ISensorFacts): ISensorDamage {
  const hits = effectiveSensorHits(unit);
  if (hits <= 0) return { hits: 0, toHitModifier: 0 };
  if (isRepresentedVehicleAttacker(unit)) {
    return {
      hits,
      toHitModifier: hits >= VEHICLE_SENSOR_HITS ? Infinity : hits,
    };
  }
  if (unit.combatStateKind || !isBattleMechLikeUnitType(unit.unitType)) {
    return { hits, toHitModifier: hits };
  }
  if (unit.cockpitType === CockpitType.TORSO_MOUNTED) {
    return { hits, toHitModifier: hits > 2 ? Infinity : hits * 2 };
  }
  const blindAt = unit.hasIndustrialStructure ? 1 : 2;
  const penalty = unit.dualCockpitGunner ? 1 : 2;
  return { hits, toHitModifier: hits >= blindAt ? Infinity : penalty };
}

/** Why a unit in battle cannot fire any weapon, if its sensors are the reason. */
export function sensorsDestroyedReason(
  unit: IUnitGameState,
): string | undefined {
  const { toHitModifier } = sensorDamage({
    ...unit,
    combatStateKind: unit.combatState?.kind,
    sensorHits: unitSensorHits(unit),
  });
  return toHitModifier === Infinity ? SENSORS_DESTROYED : undefined;
}

export const SENSORS_DESTROYED = 'Attacker sensors destroyed';
