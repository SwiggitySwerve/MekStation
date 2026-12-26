/** The engine's weapons as the screens list them. */
import type { IWeapon } from '@/simulation/ai/types';
import type { IHexGrid, IUnitGameState, IWeaponStatus } from '@/types/gameplay';

import { flightRanges } from '@/utils/gameplay/aerospace/flightRanges';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { podWeapons } from '@/utils/gameplay/aerospace/podWeapons';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import {
  isMountBelow,
  mountsBelow,
  type MountsBelow,
} from '@/utils/gameplay/underwaterGuns';
import { underwaterRanges } from '@/utils/gameplay/underwaterRanges';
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
  const below = underwaterRanges(weapon.ammoWeaponType);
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
    ...(below
      ? {
          rangesBelow: {
            ...weaponRangeProfile(weapon),
            short: below[0],
            medium: below[1],
            long: below[2],
            ...(weapon.extremeRange !== undefined && { extreme: below[3] }),
          },
        }
      : {}),
    ...(weapon.isTorpedo ? { isTorpedo: true } : {}),
    ...(weapon.attackValues ? { attackValues: weapon.attackValues } : {}),
    ...(weapon.inFlight ? { inFlight: true } : {}),
  };
}

const underWater = (weapon: IWeaponStatus, below: MountsBelow): IWeaponStatus =>
  isMountBelow(below, weapon.location)
    ? {
        ...weapon,
        ...(weapon.rangesBelow && { ranges: weapon.rangesBelow }),
        underWater: weapon.rangesBelow || weapon.isTorpedo ? 'fires' : 'silent',
      }
    : weapon;

const inFlight = (weapon: IWeaponStatus): IWeaponStatus =>
  weapon.airReach
    ? {
        ...weapon,
        ranges: weaponRangeProfile(flightRanges(weapon.airReach)),
        inFlight: true,
      }
    : weapon;

/**
 * The weapon lists as each unit fires them where it is: over the ranges of an
 * aircraft in flight, with what it took on its bomb points, or under water. The
 * store reads the lists once, before anything moves.
 */
export function withWeaponsAboard<
  T extends Readonly<Record<string, readonly IWeaponStatus[]>>,
>(
  unitWeapons: T,
  units: Readonly<Record<string, IUnitGameState>>,
  grid?: IHexGrid,
): T {
  const loaded = Object.values(units).flatMap((unit) => {
    const own = unitWeapons[unit.id];
    const pods = own ? podWeapons(unit) : [];
    const flies = isInFlight(unit);
    const below = own ? mountsBelow(grid, unit) : undefined;
    return own && (flies || below || pods.length > 0)
      ? [
          [
            unit.id,
            [
              ...(flies
                ? own.map(inFlight)
                : below
                  ? own.map((weapon) => underWater(weapon, below))
                  : own),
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
