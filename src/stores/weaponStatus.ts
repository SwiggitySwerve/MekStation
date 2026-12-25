/** The engine's weapons as the screens list them. */
import type { IWeapon } from '@/simulation/ai/types';
import type { IUnitGameState, IWeaponStatus } from '@/types/gameplay';

import { flightRanges } from '@/utils/gameplay/aerospace/flightRanges';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { podWeapons } from '@/utils/gameplay/aerospace/podWeapons';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { inferWeaponCategory } from '@/utils/gameplay/weaponAttackBuilder';

// Known source location labels -> the snake_case keys the record sheet's
// location tables use (same normalization rule as the armor adapter).
function normalizeWeaponLocation(
  location: string | undefined,
  unplaced: string,
): string {
  if (!location) return unplaced;
  return location.toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

/**
 * Project an engine `IWeapon` (simulation/AI shape) into the display
 * `IWeaponStatus` the record sheet renders. `firedThisTurn` starts false at
 * adoption; ammo counters are omitted (optional fields — the inline ammo
 * display falls back gracefully) because bin-level ammo lives on the unit
 * state, not the weapon.
 */
export function weaponStatusFromEngineWeapon(
  weapon: IWeapon,
  unplaced: string,
): IWeaponStatus {
  return {
    id: weapon.id,
    name: weapon.name,
    category: inferWeaponCategory(weapon),
    location: normalizeWeaponLocation(weapon.location, unplaced),
    ...(weapon.mountingArc !== undefined
      ? { mountingArc: weapon.mountingArc }
      : {}),
    ...(weapon.mountingArcs !== undefined
      ? { mountingArcs: weapon.mountingArcs }
      : {}),
    ...(weapon.vehicleMountLocation !== undefined
      ? { vehicleMountLocation: weapon.vehicleMountLocation }
      : {}),
    ...(weapon.vehicleIsTurretMounted !== undefined
      ? { vehicleIsTurretMounted: weapon.vehicleIsTurretMounted }
      : {}),
    ...(weapon.linkedGunIds ? { linkedGunIds: weapon.linkedGunIds } : {}),
    destroyed: weapon.destroyed ?? false,
    firedThisTurn: false,
    heat: weapon.heat,
    damage: weapon.damage,
    ranges: weaponRangeProfile(weapon),
    ...(weapon.airReach ? { airReach: weapon.airReach } : {}),
    ...(weapon.attackValues ? { attackValues: weapon.attackValues } : {}),
    ...(weapon.inFlight ? { inFlight: true } : {}),
  };
}

const inFlight = (weapon: IWeaponStatus): IWeaponStatus =>
  weapon.airReach
    ? {
        ...weapon,
        ranges: weaponRangeProfile(flightRanges(weapon.airReach)),
        inFlight: true,
      }
    : weapon;

/**
 * The weapon lists with the ranges of each aircraft in flight and what it took
 * on its bomb points: the store reads the lists once, before anything takes off.
 */
export function withWeaponsAboard<
  T extends Readonly<Record<string, readonly IWeaponStatus[]>>,
>(unitWeapons: T, units: Readonly<Record<string, IUnitGameState>>): T {
  const loaded = Object.values(units).flatMap((unit) => {
    const own = unitWeapons[unit.id];
    const pods = own ? podWeapons(unit) : [];
    const flies = isInFlight(unit);
    return own && (flies || pods.length > 0)
      ? [
          [
            unit.id,
            [
              ...(flies ? own.map(inFlight) : own),
              ...pods.map((pod) =>
                weaponStatusFromEngineWeapon(pod, 'unknown'),
              ),
            ],
          ] as const,
        ]
      : [];
  });
  return loaded.length > 0
    ? { ...unitWeapons, ...Object.fromEntries(loaded) }
    : unitWeapons;
}
