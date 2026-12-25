/**
 * Which guns of a unit are under water where it stands, and how far they shoot
 * there. MegaMek 48fcb2f64 TWGameManager.java:8864-8912, Compute.java:1391,
 * :1427-1448, UnderwaterFire.java:201-245.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { MovementType } from '@/types/gameplay';

import { isLegMountedWeaponLocation } from './hullDownRestrictions';
import { underwaterRanges } from './underwaterRanges';
import { isUnitUnderWater, unitWaterDepth } from './unitInWater';
import { effectiveWeaponLocation } from './weaponMountArcProfile';

/** The mounts of a unit that are under water. */
export type MountsBelow = 'all' | 'legs';

/**
 * What of the unit is under water: all of it once its top is, or else the legs
 * of a 'Mech, the only unit with guns in them. Undefined on land and for one
 * that jumped into the water this turn, which stays dry unless it fell.
 */
export function mountsBelow(
  grid: IHexGrid | undefined,
  unit: IUnitGameState | undefined,
  position?: IHexCoordinate,
  jumped = unit?.movementThisTurn === MovementType.Jump,
): MountsBelow | undefined {
  if (!grid || !unit || (jumped && !unit.prone)) return undefined;
  if (unitWaterDepth(grid, unit, position) <= 0) return undefined;
  return isUnitUnderWater(grid, unit, position) ? 'all' : 'legs';
}

export const isMountBelow = (
  below: MountsBelow,
  location: string | undefined,
): boolean => below === 'all' || isLegMountedWeaponLocation(location);

function gunBelow(weapon: IWeapon): IWeapon {
  const ranges = underwaterRanges(weapon.ammoWeaponType);
  if (!ranges)
    return { ...weapon, underWater: weapon.isTorpedo ? 'fires' : 'silent' };
  const [shortRange, mediumRange, longRange, extremeRange] = ranges;
  return {
    ...weapon,
    shortRange,
    mediumRange,
    longRange,
    ...(weapon.extremeRange !== undefined && { extremeRange }),
    underWater: 'fires',
  };
}

const known = new WeakMap<
  readonly IWeapon[],
  Partial<Record<MountsBelow, readonly IWeapon[]>>
>();

/** The guns with those under water as they fire there; the same list if none. */
export function gunsWithMountsBelow(
  guns: readonly IWeapon[],
  below: MountsBelow | undefined,
  unit?: IUnitGameState,
): readonly IWeapon[] {
  if (!below) return guns;
  const lists = known.get(guns) ?? {};
  let list = lists[below];
  if (!list) {
    list = guns.map((gun) =>
      isMountBelow(below, effectiveWeaponLocation(unit, gun))
        ? gunBelow(gun)
        : gun,
    );
    if (list.every((gun, index) => gun === guns[index])) list = guns;
    known.set(guns, { ...lists, [below]: list });
  }
  return list;
}
