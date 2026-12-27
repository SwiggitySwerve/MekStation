/**
 * Battle Armor editor/library synchronization helpers.
 *
 * Delegates armor code <-> typed armor conversion to the existing single owner
 * in `battleArmorBVAdapter.ts` (`EquipmentType.java:113-123`, pin `48fcb2f64`)
 * and manipulator detection to `manipulators.ts` (`MiscType.java:11500-11821`,
 * `BattleArmor.java:1820-1828`, pin `48fcb2f64`).
 */

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  type ManipulatorType,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import { itemAt } from '@/utils/indexed';

import {
  battleArmorContractArmorType,
  mapBattleArmorContractArmor,
} from './battleArmorBVAdapter';
import { isBAPersonnelMountItem } from './battleArmorCapabilities';
import {
  battleArmorArmManipulators,
  parseBattleArmorManipulator,
} from './manipulators';
import {
  battleArmorMountLocLocation,
  battleArmorMountLocToken,
  parseBattleArmorEquipmentLine,
} from './sourceEquipment';

export interface BattleArmorArmorSyncPatch {
  readonly armorType: number;
  readonly baArmorType: BAArmorType;
  readonly hasStealthSystem: boolean;
  readonly stealthType: string | undefined;
  readonly hasMimeticArmor: boolean;
  readonly hasFireResistantArmor: boolean;
  readonly sourceArmorTech?: number | undefined;
}

// Canonical contract keys for BAArmorType -> mapBattleArmorContractArmor.
const BA_ARMOR_TYPE_TO_CONTRACT: Readonly<Record<BAArmorType, string>> = {
  [BAArmorType.STANDARD]: 'STANDARD',
  [BAArmorType.STEALTH_BASIC]: 'BA_STEALTH_BASIC',
  [BAArmorType.STEALTH_IMPROVED]: 'STEALTH_IMPROVED',
  [BAArmorType.STEALTH_PROTOTYPE]: 'STEALTH_PROTOTYPE',
  [BAArmorType.FIRE_RESISTANT]: 'FIRE_RESISTANT',
  [BAArmorType.MIMETIC]: 'MIMETIC',
  [BAArmorType.REFLECTIVE]: 'REFLECTIVE',
  [BAArmorType.REACTIVE]: 'REACTIVE',
};

const STEALTH_ARMOR_TYPES: readonly BAArmorType[] = [
  BAArmorType.STEALTH_BASIC,
  BAArmorType.STEALTH_IMPROVED,
  BAArmorType.STEALTH_PROTOTYPE,
];

/**
 * Derive special armor booleans from typed BA armor.
 * Pinned MegaMek 48fcb2f64: BattleArmor.java:1289-1304, 1604-1638.
 */
export function armorFlagsForTypedArmor(
  baArmorType: BAArmorType,
): Pick<
  BattleArmorArmorSyncPatch,
  | 'hasStealthSystem'
  | 'stealthType'
  | 'hasMimeticArmor'
  | 'hasFireResistantArmor'
> {
  const hasStealthSystem = baArmorType.startsWith('Stealth');
  return {
    hasStealthSystem,
    stealthType: hasStealthSystem ? baArmorType : undefined,
    hasMimeticArmor: baArmorType === BAArmorType.MIMETIC,
    hasFireResistantArmor: baArmorType === BAArmorType.FIRE_RESISTANT,
  };
}

/** The typed armor of a numeric armor code, undefined for an unknown one. */
export function tryResolveArmorCode(
  armorType: number,
): BAArmorType | undefined {
  try {
    return mapBattleArmorContractArmor(battleArmorContractArmorType(armorType))
      .baArmorType;
  } catch {
    return undefined;
  }
}

/**
 * Synchronize numeric `armorType` and armor flags from a typed `BAArmorType`.
 * Preserves a more-specific non-zero native code (e.g. 29/30 for Standard
 * Prototype/Advanced or 32 for Stealth) when it already maps to `baArmorType`.
 */
export function syncBattleArmorFromTypedArmor(
  baArmorType: BAArmorType,
  currentArmorType?: number,
): BattleArmorArmorSyncPatch {
  const canonical = mapBattleArmorContractArmor(
    BA_ARMOR_TYPE_TO_CONTRACT[baArmorType],
  );
  const preserveSpecificCode =
    currentArmorType !== undefined &&
    currentArmorType > 0 &&
    tryResolveArmorCode(currentArmorType) === baArmorType;
  const nextArmorType = preserveSpecificCode
    ? currentArmorType
    : canonical.armorType;
  return {
    armorType: nextArmorType,
    baArmorType,
    ...armorFlagsForTypedArmor(baArmorType),
    ...(currentArmorType !== undefined && nextArmorType !== currentArmorType
      ? { sourceArmorTech: undefined }
      : {}),
  };
}

/**
 * Synchronize typed `baArmorType` and armor flags from a numeric `armorType` code.
 * Pinned MegaMek 48fcb2f64: EquipmentType.java:113-123, BattleArmor.java:1604-1638.
 */
export function syncBattleArmorFromArmorCode(
  armorType: number,
  currentArmorType?: number,
): BattleArmorArmorSyncPatch {
  const baArmorType = tryResolveArmorCode(armorType) ?? BAArmorType.STANDARD;
  return {
    armorType,
    baArmorType,
    ...armorFlagsForTypedArmor(baArmorType),
    ...(currentArmorType === undefined || armorType !== currentArmorType
      ? { sourceArmorTech: undefined }
      : {}),
  };
}

export function syncBattleArmorStealthToggle(
  current: { readonly armorType: number; readonly baArmorType: BAArmorType },
  hasStealthSystem: boolean,
  stealthType?: string,
): Partial<BattleArmorArmorSyncPatch> {
  if (hasStealthSystem) {
    const requested = STEALTH_ARMOR_TYPES.find((t) => t === stealthType);
    const target =
      requested ??
      (current.baArmorType.startsWith('Stealth')
        ? current.baArmorType
        : BAArmorType.STEALTH_BASIC);
    return syncBattleArmorFromTypedArmor(target, current.armorType);
  }
  if (current.baArmorType.startsWith('Stealth')) {
    return syncBattleArmorFromTypedArmor(BAArmorType.STANDARD);
  }
  return {
    hasStealthSystem: false,
    stealthType: undefined,
  };
}

export function syncBattleArmorMimeticToggle(
  current: { readonly armorType: number; readonly baArmorType: BAArmorType },
  hasMimeticArmor: boolean,
): Partial<BattleArmorArmorSyncPatch> {
  if (hasMimeticArmor) {
    return syncBattleArmorFromTypedArmor(
      BAArmorType.MIMETIC,
      current.armorType,
    );
  }
  if (current.baArmorType === BAArmorType.MIMETIC) {
    return syncBattleArmorFromTypedArmor(BAArmorType.STANDARD);
  }
  return { hasMimeticArmor: false };
}

export function syncBattleArmorFireResistantToggle(
  current: { readonly armorType: number; readonly baArmorType: BAArmorType },
  hasFireResistantArmor: boolean,
): Partial<BattleArmorArmorSyncPatch> {
  if (hasFireResistantArmor) {
    return syncBattleArmorFromTypedArmor(
      BAArmorType.FIRE_RESISTANT,
      current.armorType,
    );
  }
  if (current.baArmorType === BAArmorType.FIRE_RESISTANT) {
    return syncBattleArmorFromTypedArmor(BAArmorType.STANDARD);
  }
  return { hasFireResistantArmor: false };
}

const LOCATION_QUALIFIERS = new Set(['Body', 'LA', 'RA', 'TU']);

/**
 * Strip stale inline mount qualifiers (e.g. `:Body` or `:APM`) when a mount's
 * location or AP-mount flag is edited, preserving `:DWP`, `:SSWM`, `:Shots#`,
 * and `:SIZE:...` qualifiers.
 */
export function stripBattleArmorMountQualifiers(
  equipmentId: string,
  strip: { readonly location?: boolean; readonly apm?: boolean },
): string {
  const parts = equipmentId.split(':');
  if (parts.length <= 1) return equipmentId;
  const rest = parts.slice(1);
  const kept: string[] = [itemAt(parts, 0)];
  for (let i = 0; i < rest.length; i++) {
    const token = itemAt(rest, i);
    if (token === 'SIZE' && i + 1 < rest.length) {
      kept.push(token, itemAt(rest, i + 1));
      i++;
      continue;
    }
    if (strip.location && LOCATION_QUALIFIERS.has(token)) continue;
    if (strip.apm && token === 'APM') continue;
    kept.push(token);
  }
  return kept.join(':');
}

export interface BattleArmorContractMountPlacement {
  readonly equipmentId: string;
  readonly name: string;
  readonly location: BattleArmorLocation;
  readonly isAPMount: boolean;
}

/**
 * Place one fresh library mount in the editor. Catalog rows already carry the
 * suit location and AP flag as fields; a raw-BLK import keeps them as line
 * tokens while its block puts the mount in the squad, point or a trooper.
 * As `BLKBattleArmorFile.java:197-236` reads the line, the first location token
 * sets the suit location and every copy of it leaves the line, and `:APM`
 * marks the weapon AP-mounted unless the item is itself an AP mount or armored
 * glove (`BLKBattleArmorFile.java:278-289`). `:DWP`, `:SSWM`, `:Shots<n>#`,
 * `:SIZE:` and anything else stay on the line. Slotless lines are loaded
 * without a suit location (`BLKFile.java:425-475`) and are left as they are.
 */
export function placeBattleArmorContractMount(mount: {
  readonly equipmentId: string;
  readonly name: string;
  readonly location: BattleArmorLocation;
  readonly unitLocation?: string;
  readonly isAPMMounted?: boolean;
}): BattleArmorContractMountPlacement {
  const fields: BattleArmorContractMountPlacement = {
    equipmentId: mount.equipmentId,
    name: mount.name,
    location: mount.location,
    isAPMount: mount.isAPMMounted ?? false,
  };
  if (mount.unitLocation?.trim().toUpperCase() === 'NONE') return fields;
  const parsed = parseBattleArmorEquipmentLine(mount.equipmentId, 0);
  const suitLocation =
    mount.location === BattleArmorLocation.SQUAD
      ? battleArmorMountLocLocation(parsed.mountLoc)
      : undefined;
  const apm = parsed.apmMounted && !isBAPersonnelMountItem(parsed.equipName);
  const token = suitLocation ? battleArmorMountLocToken(parsed.mountLoc) : '';
  const move = (line: string) => {
    let moved = token ? line.replaceAll(token, '') : line;
    if (apm) moved = moved.replaceAll(':APM', '');
    return moved;
  };
  return {
    equipmentId: move(mount.equipmentId),
    name: move(mount.name),
    location: suitLocation ?? mount.location,
    isAPMount: fields.isAPMount || apm,
  };
}

function resolveManipulatorMountType(
  mount: Pick<IBattleArmorMountedEquipment, 'equipmentId' | 'name'>,
): ManipulatorType | undefined {
  for (const candidate of [mount.equipmentId.split(':')[0], mount.name]) {
    const internal = battleArmorArmManipulators([
      { equipmentId: `${candidate}:LA` },
    ]).leftArm;
    if (internal !== null) {
      return parseBattleArmorManipulator(internal);
    }
  }
  return undefined;
}

/**
 * Remove stale native F_BA_MANIPULATOR mounts on the edited arm when the arm's
 * manipulator selection changes, so live `leftManipulator`/`rightManipulator`
 * is authoritative for Anti-Mek eligibility, claw BV, and serialization while
 * keeping non-manipulator mounts (weapons, armor slots, other arm) untouched.
 * Pinned MegaMek 48fcb2f64: BattleArmor.java:953-985, 1820-1828; MiscType.java:11500-11821.
 */
export function syncBattleArmorManipulatorEquipment(
  equipment: readonly IBattleArmorMountedEquipment[],
  armLocation: BattleArmorLocation.LEFT_ARM | BattleArmorLocation.RIGHT_ARM,
  nextManipulator: ManipulatorType,
): IBattleArmorMountedEquipment[] {
  const armTag = armLocation === BattleArmorLocation.LEFT_ARM ? ':LA' : ':RA';
  return equipment.filter((mount) => {
    const onArm =
      mount.location === armLocation || mount.equipmentId.includes(armTag);
    if (!onArm) return true;
    const mountedType = resolveManipulatorMountType(mount);
    if (mountedType === undefined) return true;
    return mountedType === nextManipulator;
  });
}

export interface BattleArmorTurretPatch {
  readonly hasTurretMount: boolean;
  readonly turretSize?: number;
  readonly hasModularTurret?: boolean;
}

const CLEARED_BA_TURRET: BattleArmorTurretPatch = {
  hasTurretMount: false,
  turretSize: 0,
  hasModularTurret: false,
};

export function syncBattleArmorTurretMount(
  hasTurretMount: boolean,
): BattleArmorTurretPatch {
  return hasTurretMount ? { hasTurretMount: true } : CLEARED_BA_TURRET;
}

export function syncBattleArmorTurretSize(
  size: number,
  currentModular: boolean | undefined,
): BattleArmorTurretPatch {
  const nextSize = Math.max(0, Math.trunc(size));
  return nextSize === 0
    ? CLEARED_BA_TURRET
    : {
        hasTurretMount: true,
        turretSize: nextSize,
        hasModularTurret: currentModular ?? false,
      };
}

export function syncBattleArmorChassisType(
  chassisType: BattleArmorChassisType,
  current: {
    readonly hasTurretMount: boolean;
    readonly turretSize?: number;
    readonly hasModularTurret?: boolean;
  },
): {
  readonly chassisType: BattleArmorChassisType;
} & Partial<BattleArmorTurretPatch> {
  return {
    chassisType,
    ...(chassisType !== BattleArmorChassisType.QUAD &&
    (current.hasTurretMount ||
      current.turretSize !== undefined ||
      current.hasModularTurret)
      ? CLEARED_BA_TURRET
      : {}),
  };
}

/**
 * Synchronize pure tech base edits so Mixed identity, stale stock armor tech,
 * and Clan-only exoskeleton HarJel flags never mask an explicit `setTechBase`.
 * Pinned MegaMek 48fcb2f64: BLKBattleArmorFile.java:73-79, BLKFile.java:1950-1989.
 */
export function syncBattleArmorTechBase(
  techBase: TechBase,
  current: {
    readonly techBase: TechBase;
    readonly techBaseMode?: TechBaseMode;
    readonly clanExoWithoutHarJel?: boolean;
  },
): {
  readonly techBase: TechBase;
  readonly techBaseMode: undefined;
  readonly chassisTechBase: undefined;
  readonly sourceArmorTech?: undefined;
  readonly clanExoWithoutHarJel?: false;
} {
  const changed =
    current.techBase !== techBase ||
    current.techBaseMode === TechBaseMode.MIXED;
  return {
    techBase,
    techBaseMode: undefined,
    chassisTechBase: undefined,
    ...(changed ? { sourceArmorTech: undefined } : {}),
    ...(techBase !== TechBase.CLAN && current.clanExoWithoutHarJel
      ? { clanExoWithoutHarJel: false as const }
      : {}),
  };
}
