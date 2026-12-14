/**
 * Pinned Battle Armor critical-slot and flag metadata resolution.
 *
 * Reuses `sourceEquipmentMass.ts`, `equipmentBVResolver`, `battleArmorMounts.ts`,
 * and `manipulators.ts` so every equipment identity, manipulator map, and ammo
 * pool has one owner.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `ArmorType.java:236,1422-1834` (all ArmorType records are spreadable)
 * - `MiscType.java:4982-4989,11500-11860,11968-12299` (BA misc slots & flags)
 * - `Infantry.java:117-120`, `InfantryAttack.java:52,61` (0-slot internal attacks)
 * - `ISBATaser.java:68-85`, `ISBACompactNarc.java:60-72`, `CLBACompactNarc.java:57-75`
 * - `TestBattleArmor.java:123-185,684-877,931-1030`
 */

import type { EquipmentCatalogEntry } from '../equipmentBV/types';

import { getAmmunitionEntry, getEquipmentEntry } from '../equipmentBVResolver';
import {
  BA_NEURAL_INTERFACE,
  baAmmoPool,
  isBattleArmorNeuralInterface,
} from './battleArmorMounts';
import { battleArmorArmManipulators } from './manipulators';
import {
  type BAMountKind,
  type ParsedBAMountLine,
  type ResolvedBAMount,
} from './sourceEquipment';
import { resolveBattleArmorMount } from './sourceEquipmentMass';

// Infantry.java:117-120; InfantryAttack.java:52,61 (0-slot internal attack weapons).
const INFANTRY_ATTACK_INTERNAL_NAMES = new Set([
  'legattack',
  'swarmmek',
  'swarmweaponmek',
  'stopswarm',
]);

// TestBattleArmor.BAManipulator (TestBattleArmor.java:123-136) pair-mounted manipulators.
export const PAIR_MOUNTED_MANIPULATORS: ReadonlySet<string> = new Set([
  'BABasicManipulatorMineClearance',
  'BABattleClawMagnets',
  'BACargoLifter',
  'BAHeavyBattleClawMagnets',
]);

// MiscType.java:12002 (CLBAMyomerBooster is the only non-ArmorType spreadable BA misc).
const SPREADABLE_BA_MISC_IDS = new Set(['clbamyomerbooster-registry']);

// MiscType.java:11855, 12159, 12214.
const BA_DWP_CATALOG_ID = 'detachable-weapon-pack';
const BA_APM_CATALOG_ID = 'baapmount';
const BA_MEA_CATALOG_ID = 'bamea';
const BA_ARMORED_GLOVE_INTERNAL_NAME = 'BAArmoredGlove';

// WeaponType.F_TASER (ISBATaser.java:85; ISMekTaser.java).
const TASER_WEAPON_CATALOG_IDS = new Set([
  'isbataser-registry',
  'battlemech-taser',
]);

export interface BACriticalMountContext {
  readonly weightClass: number;
  readonly isClanChassis: boolean;
  readonly isMixedTech: boolean;
  readonly fallbackPrefix: 'Clan ' | 'IS ';
}

export interface ResolvedBACriticalMount {
  readonly parsed: ParsedBAMountLine;
  readonly displayName: string;
  readonly kind: BAMountKind;
  readonly catalogId: string;
  /** Reused `ResolvedBAMount` when available for `resolveBattleArmorDwpAmmoLinks`. */
  readonly massMount?: ResolvedBAMount;
  /** Base Java `EquipmentType.getNumCriticalSlots(ba, size)` before spreadable/manipulator/APM overrides. */
  readonly criticalSlots: number;
  /** True for `ArmorType` (`ArmorType.java:236`) and `CLBAMyomerBooster` (`MiscType.java:12002`). */
  readonly isSpreadable: boolean;
  /** Pinned `BattleArmor.MANIPULATOR_TYPE_STRINGS` internal name, or null if not a manipulator. */
  readonly manipulatorInternalName: string | null;
  /** `MiscType.F_AP_MOUNT` — true for both `BAAPMount` and `BAArmoredGlove` (`MiscType.java:11511,12160`). */
  readonly isApMount: boolean;
  /** `MiscType.F_ARMORED_GLOVE` (`MiscType.java:11511`). */
  readonly isArmoredGlove: boolean;
  /** `MiscType.F_DETACHABLE_WEAPON_PACK` (`MiscType.java:12216`). */
  readonly isDwp: boolean;
  /** `EquipmentTypeLookup.BA_MODULAR_EQUIPMENT_ADAPTOR` (`MiscType.java:11852`). */
  readonly isModularEquipmentAdaptor: boolean;
  /** `WeaponType.F_INFANTRY` (infantry AP weapon from catalog `allowedUnitTypes`). */
  readonly isInfantryWeapon: boolean;
  /** `WeaponType.F_INFANTRY_ATTACK` (`InfantryAttack.java:52`). */
  readonly isInfantryAttack: boolean;
  /** False when catalog `allowedUnitTypes` explicitly excludes both Battle Armor and Infantry. */
  readonly isValidBaOrInfantryWeapon: boolean | undefined;
  /** `WeaponType.F_TASER` (`ISBATaser.java:85`). */
  readonly isTaserWeapon: boolean;
  /** `AmmoTypeEnum.NARC` (`ISBACompactNarc.java`, `CLBACompactNarc.java`, `NarcWeapon.java`). */
  readonly isNarcWeapon: boolean;
  /** `AmmoTypeEnum.BA_TUBE` (`AmmoType.java:185,4555`). */
  readonly isTubeArtilleryAmmo: boolean;
  /** Shared `ammoType:rackSize` pool (`battleArmorMounts.ts:baAmmoPool`). */
  readonly ammoPool?: string;
}

export type BACriticalMountResolution =
  | { readonly ok: true; readonly mount: ResolvedBACriticalMount }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly parsed: ParsedBAMountLine;
    };

/**
 * Identify a pinned `F_BA_MANIPULATOR` internal name via the single owner in
 * `manipulators.ts` (`battleArmorArmManipulators`), avoiding a duplicate name map.
 */
function resolveManipulatorInternalName(equipName: string): string | null {
  if (!equipName || equipName.includes(':LA') || equipName.includes(':RA')) {
    return null;
  }
  return battleArmorArmManipulators([{ equipmentId: `${equipName}:LA` }])
    .leftArm;
}

function isSpreadableEntry(
  catalogId: string,
  entry: EquipmentCatalogEntry | undefined,
): boolean {
  if (SPREADABLE_BA_MISC_IDS.has(catalogId)) return true;
  // ArmorType.java:236 sets spreadable = true on all ArmorType records.
  if (entry?.special?.some((s) => s.includes('/ArmorType.java:'))) return true;
  return false;
}

function resolveCatalogEntryForMount(
  catalogId: string,
  kind: BAMountKind,
): EquipmentCatalogEntry | undefined {
  return kind === 'ammo'
    ? (getAmmunitionEntry(catalogId) ?? getEquipmentEntry(catalogId))
    : getEquipmentEntry(catalogId);
}

function isLegacySizedMissionStorage(equipName: string): boolean {
  return /^mission equipment storage\s*\(/i.test(equipName);
}

function isLegacySizedCargoLifter(equipName: string): boolean {
  return /^bacargolifter\s*\(/i.test(equipName);
}

/**
 * Resolve one parsed BLK Battle Armor line into critical-slot and carrier-flag
 * metadata. Unrecognized items or missing `criticalSlots` metadata return an
 * explicit `ok: false` gap rather than guessing `0` or `1`.
 */
export function resolveBattleArmorCriticalMount(
  parsed: ParsedBAMountLine,
  context: BACriticalMountContext,
): BACriticalMountResolution {
  if (parsed.parseError) {
    return { ok: false, reason: parsed.parseError, parsed };
  }

  const lowerName = parsed.equipName.toLowerCase();

  // InfantryAttack.java:52,61: 0-slot internal attack weapons (LegAttack, SwarmMek, etc.).
  if (INFANTRY_ATTACK_INTERNAL_NAMES.has(lowerName)) {
    return {
      ok: true,
      mount: {
        parsed,
        displayName: parsed.equipName,
        kind: 'weapon',
        catalogId: lowerName,
        criticalSlots: 0,
        isSpreadable: false,
        manipulatorInternalName: null,
        isApMount: false,
        isArmoredGlove: false,
        isDwp: false,
        isModularEquipmentAdaptor: false,
        isInfantryWeapon: false,
        isInfantryAttack: true,
        isValidBaOrInfantryWeapon: false,
        isTaserWeapon: false,
        isNarcWeapon: false,
        isTubeArtilleryAmmo: false,
      },
    };
  }

  // MiscType.java:12267: Mission Equipment Storage takes 1 critical slot regardless of legacy size text.
  if (isLegacySizedMissionStorage(parsed.equipName)) {
    return {
      ok: true,
      mount: {
        parsed,
        displayName: 'Mission Equipment Storage',
        kind: 'misc',
        catalogId: 'mission-equipment-storage',
        criticalSlots: 1,
        isSpreadable: false,
        manipulatorInternalName: null,
        isApMount: false,
        isArmoredGlove: false,
        isDwp: false,
        isModularEquipmentAdaptor: false,
        isInfantryWeapon: false,
        isInfantryAttack: false,
        isValidBaOrInfantryWeapon: undefined,
        isTaserWeapon: false,
        isNarcWeapon: false,
        isTubeArtilleryAmmo: false,
      },
    };
  }

  // MiscType.java:11610-11617: BACargoLifter is a 0-slot manipulator regardless of legacy size text.
  if (isLegacySizedCargoLifter(parsed.equipName)) {
    return {
      ok: true,
      mount: {
        parsed,
        displayName: 'BA Manipulators [Cargo Lifter]',
        kind: 'misc',
        catalogId: 'bacargolifter-registry',
        criticalSlots: 0,
        isSpreadable: false,
        manipulatorInternalName: 'BACargoLifter',
        isApMount: false,
        isArmoredGlove: false,
        isDwp: false,
        isModularEquipmentAdaptor: false,
        isInfantryWeapon: false,
        isInfantryAttack: false,
        isValidBaOrInfantryWeapon: undefined,
        isTaserWeapon: false,
        isNarcWeapon: false,
        isTubeArtilleryAmmo: false,
      },
    };
  }

  // Reuse sourceEquipmentMass.ts for exact BLK equipment lookup and ammo pool metadata.
  const massRes = resolveBattleArmorMount(parsed, context);

  // If mass failed only because of variable weight or missing ammo shots/kgPerShot,
  // still check whether catalog criticalSlots metadata exists without guessing.
  let kind: BAMountKind;
  let catalogId: string;
  let massMount: ResolvedBAMount | undefined;
  let entry: EquipmentCatalogEntry | undefined;
  let ammoPool: string | undefined;

  if (massRes.ok) {
    massMount = massRes.mount;
    kind = massMount.kind;
    catalogId = massMount.catalogId;
    ammoPool = massMount.ammoPool;
    entry = resolveCatalogEntryForMount(catalogId, kind);
  } else {
    // Allow non-BA weapons/misc whose mass is variable or ammo without :Shots
    // to resolve criticalSlots directly from the catalog when unambiguously present.
    const fallbackEntry =
      getEquipmentEntry(parsed.equipName) ??
      getEquipmentEntry(`${context.fallbackPrefix}${parsed.equipName}`) ??
      getAmmunitionEntry(parsed.equipName) ??
      getAmmunitionEntry(`${context.fallbackPrefix}${parsed.equipName}`);
    if (!fallbackEntry) {
      return { ok: false, reason: massRes.reason, parsed };
    }
    entry = fallbackEntry;
    catalogId = fallbackEntry.id;
    kind =
      fallbackEntry.category === 'Ammunition' ||
      getAmmunitionEntry(fallbackEntry.id) !== undefined
        ? 'ammo'
        : ['Ballistic', 'Energy', 'Missile', 'Physical', 'Artillery'].includes(
              fallbackEntry.category,
            )
          ? 'weapon'
          : 'misc';
    ammoPool = baAmmoPool(parsed.equipName);
  }

  const isNeuralInterface = isBattleArmorNeuralInterface(parsed.equipName);
  const manipulatorInternalName =
    kind === 'misc' ? resolveManipulatorInternalName(parsed.equipName) : null;
  const isArmoredGlove =
    manipulatorInternalName === BA_ARMORED_GLOVE_INTERNAL_NAME;
  const isDwp = kind === 'misc' && catalogId === BA_DWP_CATALOG_ID;
  const isApMount =
    kind === 'misc' && (catalogId === BA_APM_CATALOG_ID || isArmoredGlove);
  const isModularEquipmentAdaptor =
    kind === 'misc' && catalogId === BA_MEA_CATALOG_ID;

  let criticalSlots: number | undefined;
  if (isNeuralInterface) {
    // MiscType.java:4982-4989: BattleMech Neural Interface Unit takes 2 BA critical slots.
    criticalSlots = BA_NEURAL_INTERFACE.slots;
  } else if (isDwp) {
    // MiscType.java:12214: Detachable Weapon Pack takes 1 critical slot.
    criticalSlots = 1;
  } else if (
    entry?.criticalSlots !== undefined &&
    Number.isInteger(entry.criticalSlots) &&
    entry.criticalSlots >= 0
  ) {
    criticalSlots = entry.criticalSlots;
  }

  if (criticalSlots === undefined) {
    return {
      ok: false,
      reason: `${parsed.rawLine}: missing criticalSlots catalog metadata for "${catalogId}"`,
      parsed,
    };
  }

  const allowedTypes = entry?.allowedUnitTypes;
  const isInfantryWeapon =
    kind === 'weapon' &&
    Array.isArray(allowedTypes) &&
    allowedTypes.includes('Infantry') &&
    !allowedTypes.includes('Battle Armor');
  const isValidBaOrInfantryWeapon =
    kind === 'weapon' && Array.isArray(allowedTypes)
      ? allowedTypes.includes('Battle Armor') ||
        allowedTypes.includes('Infantry')
      : undefined;

  const isTaserWeapon =
    kind === 'weapon' &&
    (TASER_WEAPON_CATALOG_IDS.has(catalogId) ||
      /^is\s*ba\s*taser$/i.test(parsed.equipName));
  const isNarcWeapon =
    kind === 'weapon' &&
    (ammoPool?.startsWith('NARC:') === true ||
      /(?:compact\s*narc|narc\s*beacon|inarc)/i.test(parsed.equipName));
  const isTubeArtilleryAmmo =
    kind === 'ammo' &&
    (ammoPool === 'BA_TUBE:3' ||
      catalogId === 'isbatubeartilleryammo-registry');

  const displayName = isNeuralInterface
    ? BA_NEURAL_INTERFACE.name
    : (entry?.name ?? parsed.equipName);

  return {
    ok: true,
    mount: {
      parsed,
      displayName,
      kind,
      catalogId,
      massMount,
      criticalSlots,
      isSpreadable: isSpreadableEntry(catalogId, entry),
      manipulatorInternalName,
      isApMount,
      isArmoredGlove,
      isDwp,
      isModularEquipmentAdaptor,
      isInfantryWeapon,
      isInfantryAttack: false,
      isValidBaOrInfantryWeapon,
      isTaserWeapon,
      isNarcWeapon,
      isTubeArtilleryAmmo,
      ammoPool,
    },
  };
}
