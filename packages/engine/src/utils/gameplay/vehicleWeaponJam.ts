/**
 * A vehicle gun jammed by a "weapon jammed" critical: which guns the critical
 * may take, and the crew clearing one by giving up the vehicle's fire. The gun
 * is in `jammedWeapons` like any jam, so it cannot fire; only these jams, kept
 * per location, can be cleared this way.
 */
import type {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import type {
  IGameEvent,
  IGameSession,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';

import { createAttackLockedEvent } from './gameEvents/combat';
import { getUnitOperability } from './unitOperability';
import { mayGiveUpFire } from './vehicleTurretLifecycle';

/**
 * The guns of a location that a jam may take: neither destroyed nor already
 * jammed (Tank.java:2083-2087, TWGameManager.java:22661-22671). `undefined`
 * for a battle that records no guns for its vehicles.
 */
export function jammableVehicleGuns(
  definition: IGameUnit | undefined,
  location: VehicleLocation | VTOLLocation,
  unit: IUnitGameState,
): readonly { readonly id: string; readonly name: string }[] | undefined {
  const byLocation =
    definition?.vehicleInit?.criticalAvailability?.weaponsByLocation;
  if (byLocation === undefined) return undefined;
  return (byLocation[location] ?? []).filter(
    ({ id }) =>
      !unit.jammedWeapons?.includes(id) &&
      !unit.componentDamage?.weaponsDestroyed.includes(id),
  );
}

/** The guns the crew may clear: those the critical jammed and that survive. */
export function clearableWeaponJams(unit: IUnitGameState): readonly string[] {
  const damage = unit.componentDamage;
  return Object.values(damage?.vehicleCriticalsByLocation ?? {})
    .flatMap((location) => location?.jammedWeaponIds ?? [])
    .filter((id) => !damage?.weaponsDestroyed.includes(id));
}

/** A jammed gun and a crew that is not stunned (Tank.java:2386). */
export function canClearWeaponJam(
  unit: IUnitGameState,
  weaponId: string,
): boolean {
  return (
    unit.combatState?.kind === 'vehicle' &&
    unit.combatState.state.motive.crewStunnedPhases <= 0 &&
    clearableWeaponJams(unit).includes(weaponId) &&
    getUnitOperability(unit).canAct
  );
}

/** Whether the unit may give the order now; a unit that has fired may not. */
export function mayOrderWeaponJamCleared(
  session: IGameSession,
  unitId: string | null | undefined,
  weaponId: string,
): boolean {
  return mayGiveUpFire(session, unitId, (unit) =>
    canClearWeaponJam(unit, weaponId),
  );
}

/** One gun per order (WeaponMalfunctionRepairHandler.java:63-80). */
export function withWeaponJamCleared(
  unit: IUnitGameState,
  weaponId: string,
): IUnitGameState {
  const { componentDamage } = unit;
  if (!componentDamage) return unit;
  const byLocation = Object.entries(
    componentDamage.vehicleCriticalsByLocation ?? {},
  ).map(([location, damage]) => {
    const jammed = damage?.jammedWeaponIds?.filter((id) => id !== weaponId);
    return [
      location,
      jammed === undefined || jammed.length === damage?.jammedWeaponIds?.length
        ? damage
        : {
            ...damage,
            jammedWeaponIds: jammed,
            weaponsJammed: (damage?.weaponsJammed ?? 1) - 1,
          },
    ] as const;
  });
  return {
    ...unit,
    jammedWeapons: unit.jammedWeapons?.filter((id) => id !== weaponId),
    componentDamage: {
      ...componentDamage,
      vehicleCriticalsByLocation: Object.fromEntries(byLocation),
    },
  };
}

/** The activation that clears the gun: it ends the unit's fire for the turn. */
export function weaponJamClearedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  clearedWeaponJam: string,
): IGameEvent {
  const event = createAttackLockedEvent(gameId, sequence, turn, unitId);
  return { ...event, payload: { unitId, clearedWeaponJam } };
}
