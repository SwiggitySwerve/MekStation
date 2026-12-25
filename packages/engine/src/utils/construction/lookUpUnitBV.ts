/**
 * Battle Value of the units that are for look-up only: gun emplacements,
 * buildings and handheld weapons. It is worked out from a unit's own file when
 * it is shown; nothing stores it. MegaMek 48fcb2f64 BVCalculator.java:272-290
 * with GunEmplacement-, AbstractBuildingEntity- and HandheldWeaponBVCalculator.
 * Weapons, links, the targeting computer and the ammunition cap are those of
 * vehicles; what differs per kind is here.
 */
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { calculateMountedDefensiveEquipmentBV } from './battleValueEquipment';
import { calculateOffensiveSpeedFactor } from './battleValueMovement';
import { isAmmunitionEquipmentId } from './equipmentBV/catalogLoader';
import { getEquipmentEntry } from './equipmentBVResolver';
import { partitionVehicleBVMounts } from './vehicle/vehicleBVMounts';
import { calculateVehicleOffensiveBV } from './vehicle/vehicleBVOffensive';

export interface ILookUpUnitBVFacts {
  readonly unitType?: string;
  /** Buildings and handheld weapons. */
  readonly armorPoints?: number;
  /** Buildings only. */
  readonly constructionFactor?: number;
  readonly equipment?: readonly {
    readonly id: string;
    /** The mount as its file writes it, with its suffixes. */
    readonly name?: string;
    readonly shots?: number;
  }[];
}

/** A number, or what is missing to work one out. Never a partial number. */
export type LookUpUnitBV =
  | { readonly bv: number }
  | { readonly missing: readonly string[] };

/** A mount's name without the suffixes for size, shots and turret mounting. */
export function plainMountName(source: string): string {
  return source
    .replace(/:SIZE:[\d.]+$/i, '')
    .replace(/:Shots\d+#$/i, '')
    .replace(/\((?:ST|PT)\)$/i, '');
}

/** The catalog holds no power generator; MegaMek's has no Battle Value (PowerGeneratorType.java:61-65). */
const POWER_GENERATOR = /PowerGenerator$/;

/**
 * The mounts as the shared lists take them. A handheld weapon prices a bin by
 * the tons it carries (HandheldWeaponBVCalculator.java, getAmmoBV;
 * AmmoMounted.java:173-175), so its bins carry their own value.
 */
function mountsOf(unit: ILookUpUnitBVFacts) {
  const missing = new Set<string>();
  const mounts = (unit.equipment ?? []).flatMap(({ id, name = id, shots }) => {
    const plain = plainMountName(name);
    if (POWER_GENERATOR.test(plain)) return [];
    const entry = getEquipmentEntry(id);
    if (!entry) {
      missing.add(plain);
      return [];
    }
    const mount = { equipmentId: id, location: 'GUNS' };
    if (
      unit.unitType !== UnitType.HANDHELD_WEAPON ||
      !isAmmunitionEquipmentId(id)
    )
      return [mount];
    const kgPerShot =
      entry.kgPerShot ??
      (entry.shotsPerTon && entry.weight !== undefined
        ? (entry.weight * 1000) / entry.shotsPerTon
        : undefined);
    if (shots === undefined || kgPerShot === undefined) {
      missing.add(plain);
      return [];
    }
    return [
      { ...mount, bvOverride: (entry.battleValue * kgPerShot * shots) / 1000 },
    ];
  });
  return { mounts, missing: [...missing] };
}

export function calculateLookUpUnitBV(unit: ILookUpUnitBVFacts): LookUpUnitBV {
  const { unitType, armorPoints, constructionFactor } = unit;
  const { mounts, missing } = mountsOf(unit);
  const isBuilding = unitType === UnitType.BUILDING;
  const isHandheld = unitType === UnitType.HANDHELD_WEAPON;
  if (!isBuilding && !isHandheld && unitType !== UnitType.GUN_EMPLACEMENT)
    throw new Error(`Not a look-up unit: ${String(unitType)}`);
  if ((isBuilding || isHandheld) && armorPoints === undefined)
    missing.push('Armor Points');
  if (isBuilding && constructionFactor === undefined)
    missing.push('Construction Factor');
  if (missing.length > 0) return { missing };

  const lists = partitionVehicleBVMounts(mounts);
  const all = mounts.map((mount) => ({
    id: mount.equipmentId,
    location: mount.location,
  }));
  // Only the three sums are read; the vehicle's own weight and speed are not.
  const offence = calculateVehicleOffensiveBV({
    ...lists,
    motionType: GroundMotionType.TRACKED,
    cruiseMP: 0,
    flankMP: 0,
    tonnage: 0,
    totalArmorPoints: 0,
    totalStructurePoints: 0,
    chassisEquipment: all.map(({ id }) => id),
    armorEquipment: all,
  });
  const weapons =
    offence.weaponBV + offence.ammoBV + offence.offensiveEquipmentBV;
  const defence = calculateMountedDefensiveEquipmentBV(
    lists.defensiveEquipment,
  );

  // HandheldWeaponBVCalculator.java: armor x 2, no factor and no speed.
  if (isHandheld)
    return { bv: Math.round((armorPoints ?? 0) * 2 + defence + weapons) };
  // Neither moves, so both take the speed factor of 0 MP (BVCalculator.java:1101-1112).
  const speed = calculateOffensiveSpeedFactor(0, 0, 0);
  // AbstractBuildingEntityBVCalculator.java: armor x 2.5, construction factor
  // x 1.5, all halved; 50 per hex, and a shipped building has one hex.
  // GunEmplacementBVCalculator.java: no armor or structure, defence halved.
  const structure = isBuilding
    ? (armorPoints ?? 0) * 2.5 + (constructionFactor ?? 0) * 1.5
    : 0;
  const hexes = isBuilding ? 50 : 0;
  return {
    bv: Math.round((structure + defence) * 0.5 + (weapons + hexes) * speed),
  };
}
