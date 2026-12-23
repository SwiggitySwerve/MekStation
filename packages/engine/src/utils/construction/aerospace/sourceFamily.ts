import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { readBlkInteger } from '@/services/conversion/blkConstructionFields';
import { BLK_UNIT_TYPE_MAP } from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

export type AerospaceFighterChassisFamily =
  | 'aerospaceFighter'
  | 'conventionalFighter';

export type AerospaceSmallCraftChassisFamily = 'smallCraft' | 'dropShip';

export type AerospaceCapitalChassisFamily =
  | 'jumpShip'
  | 'warShip'
  | 'spaceStation';

export type AerospaceChassisFamily =
  | AerospaceFighterChassisFamily
  | AerospaceSmallCraftChassisFamily
  | AerospaceCapitalChassisFamily;

// MegaMek 48fcb2f64, TestEntity.java:147-156. Fixed-wing support
// shares a local fighter type but verifies under TestSupportVehicle.
const chassisByType = new Map<UnitType, AerospaceChassisFamily>([
  [UnitType.AEROSPACE, 'aerospaceFighter'],
  [UnitType.CONVENTIONAL_FIGHTER, 'conventionalFighter'],
  [UnitType.SMALL_CRAFT, 'smallCraft'],
  [UnitType.DROPSHIP, 'dropShip'],
  [UnitType.JUMPSHIP, 'jumpShip'],
  [UnitType.WARSHIP, 'warShip'],
  [UnitType.SPACE_STATION, 'spaceStation'],
]);

const sourceTypes = new Map<string, UnitType>();
for (const [tag, type] of Object.entries(BLK_UNIT_TYPE_MAP)) {
  if (!chassisByType.has(type)) continue;
  sourceTypes.set(tag.toLowerCase(), type);
  sourceTypes.set(type.toLowerCase(), type);
  sourceTypes.set(type.toLowerCase().replaceAll(' ', ''), type);
}

export function isFixedWingSupportSource(unitType: string): boolean {
  return unitType.trim().toLowerCase() === 'fixedwingsupport';
}

export function resolveAerospaceChassisFamily(
  unitType: string,
): AerospaceChassisFamily | undefined {
  if (isFixedWingSupportSource(unitType)) return undefined;
  const type = sourceTypes.get(unitType.trim().toLowerCase());
  return type === undefined ? undefined : chassisByType.get(type);
}

export type AerospaceVerifierFamily =
  | 'TestAero'
  | 'TestSmallCraft'
  | 'TestAdvancedAerospace';

export function getAerospaceVerifierFamily(
  family: AerospaceChassisFamily,
): AerospaceVerifierFamily {
  if (family === 'aerospaceFighter' || family === 'conventionalFighter')
    return 'TestAero';
  if (family === 'smallCraft' || family === 'dropShip') return 'TestSmallCraft';
  return 'TestAdvancedAerospace';
}

export function isFighterAerospaceFamily(
  family: AerospaceChassisFamily,
): family is AerospaceFighterChassisFamily {
  return getAerospaceVerifierFamily(family) === 'TestAero';
}

export function isCapitalAerospaceFamily(
  family: AerospaceChassisFamily,
): family is AerospaceCapitalChassisFamily {
  return getAerospaceVerifierFamily(family) === 'TestAdvancedAerospace';
}

const DRIVE_CORE_STANDARD = 0; // Jumpship.java:89
const DRIVE_CORE_COMPACT = 1; // Jumpship.java:90
const DRIVE_CORE_NONE = 3; // Jumpship.java:92
const DRIVE_CORE_PRIMITIVE = 4; // Jumpship.java:93
const COCKPIT_PRIMITIVE = 3; // Aero.java:109
const T_ARMOR_PRIMITIVE_AERO = 40; // EquipmentType.java:125

/** The K-F jump range without a `jump_range` block (Jumpship.java:118). */
export const DEFAULT_JUMP_RANGE = 30;

/** Whether a vessel without a `sail` block has one (Jumpship.java:116; SpaceStation.java:71). */
export function hasSailByDefault(
  family: AerospaceCapitalChassisFamily,
): boolean {
  return family !== 'spaceStation';
}

/**
 * Resolve K-F drive core type per pinned MegaMek constructors and BLK loaders.
 * MegaMek 48fcb2f64: Jumpship.java:117 (default 0); Warship.java:74 (default 1);
 * SpaceStation.java:70 (default 3); BLKWarshipFile.java:167-169 (reads `kf_core`;
 * BLKJumpshipFile and BLKSpaceStationFile do not read `kf_core`).
 */
export function resolveCapitalDriveCoreType(
  family: AerospaceCapitalChassisFamily,
  rawTags: IBlkDocument['rawTags'],
): number {
  if (family === 'spaceStation') return DRIVE_CORE_NONE;
  if (family === 'jumpShip') return DRIVE_CORE_STANDARD;
  return readBlkInteger(rawTags, 'kf_core').value ?? DRIVE_CORE_COMPACT;
}

/**
 * Hierarchy-specific `isPrimitive()` predicate matching MegaMek 48fcb2f64:
 * - AeroSpaceFighter: `cockpitType === 3` (Aero.java:2513-2515; BLKAeroSpaceFighterFile.java:129-131)
 * - ConvFighter: always `false` (BLKConvFighterFile never loads `cockpit_type`; defaults to 0 at Aero.java:175)
 * - SmallCraft & DropShip: `armorType === 40` (SmallCraft.java:153-155; EquipmentType.java:125)
 * - JumpShip, WarShip, SpaceStation: `driveCoreType === 4` (Jumpship.java:1232-1234), NOT `armorType === 40`
 */
export function isAerospaceSourcePrimitive(
  source: Pick<
    IBlkDocument,
    'unitType' | 'rawTags' | 'cockpitType' | 'armorType'
  >,
): boolean {
  const family = resolveAerospaceChassisFamily(source.unitType);
  if (!family) return false;
  switch (family) {
    case 'aerospaceFighter':
      return (source.cockpitType ?? 0) === COCKPIT_PRIMITIVE;
    case 'conventionalFighter':
      return false;
    case 'smallCraft':
    case 'dropShip':
      return source.armorType === T_ARMOR_PRIMITIVE_AERO;
    case 'jumpShip':
    case 'warShip':
    case 'spaceStation':
      return (
        resolveCapitalDriveCoreType(family, source.rawTags) ===
        DRIVE_CORE_PRIMITIVE
      );
  }
}
