/**
 * Pinned Battle Armor BLK header parsing, structure mass, and turret mass.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:64-156`, `BLKFile.java:654-741`
 * - `EntityMovementMode.java:256-305`, `BattleArmor.java:328`
 * - `TestBattleArmor.java:72-90,187-238,435-501`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  parseBlkMovementMode,
  readBlkFieldLines,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { TechBase } from '@/types/enums/TechBase';
import {
  BA_SQUAD_SIZE_MAX,
  BA_SQUAD_SIZE_MIN,
} from '@/types/unit/BattleArmorInterfaces';
import {
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  toCompoundTechLevel,
  type IUnitTechnologyIdentity,
} from '@/utils/construction/unitTechnology';

import {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
  type BattleArmorMotionMode,
} from './sourceStructure';
import {
  BATTLE_ARMOR_WEIGHT_CLASS_MAX_CODE,
  BATTLE_ARMOR_WEIGHT_CLASS_MIN_CODE,
  isBattleArmorWeightClassCode,
  type BattleArmorWeightClassCode,
} from './weightClass';

export {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
};

/** Structural parsed-BLK input satisfied directly by `IBlkDocument`. */
export type BattleArmorBlkSource = Pick<
  IBlkDocument,
  | 'unitType'
  | 'type'
  | 'chassis'
  | 'motionType'
  | 'cruiseMP'
  | 'jumpingMP'
  | 'armor'
  | 'armorType'
  | 'armorTech'
  | 'trooperCount'
  | 'weightClass'
  | 'equipmentByLocation'
  | 'rawTags'
>;

export interface ParsedBATurretHeader {
  readonly turretCapacity?: number;
  readonly modularTurret: boolean;
  readonly gap?: string;
}

export interface ParsedBAHeader {
  readonly isClanChassis: boolean;
  readonly isMixedTech: boolean;
  readonly fallbackPrefix: 'Clan ' | 'IS ';
  readonly clanExoWithoutHarJel: boolean;
  readonly squadSize?: number;
  readonly squadSizeGap?: string;
  readonly weightClass?: BattleArmorWeightClassCode;
  readonly weightClassGap?: string;
  readonly armorPerTrooper?: number;
  readonly armorArrayGap?: string;
  readonly isQuad?: boolean;
  readonly structureWeight?: number;
  readonly structureGap?: string;
  readonly armorTypeCode?: number;
  readonly armorTypeGap?: string;
  readonly armorTechLevel?: number;
  readonly armorTechInvalid?: boolean;
  readonly turretCapacity?: number;
  readonly modularTurret: boolean;
  readonly turretGap?: string;
  readonly miscTurretWeight?: number;
  readonly miscTurretGap?: string;
}

export type BAHeaderParseResult =
  | { readonly ok: true; readonly header: ParsedBAHeader }
  | { readonly ok: false; readonly unavailable: string };

// TechConstants.java:59 -> T_CLAN_TW (governs BLKBattleArmorFile.java:205).
const T_CLAN_TW = 2;
// Bare "IS" year only toggles T_INTRO_BOX_SET (0) vs T_IS_TW_NON_BOX (1),
// neither of which changes chassis side, mixed flag, or T_CLAN_TW prefix.
const BA_HEADER_DECODE_YEAR = 3050;

function readRawTagInsensitive(
  tags: IBlkDocument['rawTags'],
  name: string,
): string | undefined {
  return readBlkFieldLines(tags, name)[0];
}

function readBoundedInt(
  typed: number | undefined,
  rawTags: Record<string, string | string[]> | undefined,
  tagName: string,
  min: number,
  max: number,
  gapMessage: string,
): { readonly value?: number; readonly gap?: string } {
  const field = readBlkInteger(rawTags, tagName, typed);
  if (
    field.present &&
    field.value !== undefined &&
    field.value >= min &&
    field.value <= max
  ) {
    return { value: field.value };
  }
  return { gap: gapMessage };
}

function parseMotionMode(raw: string): BattleArmorMotionMode | undefined {
  const mode = parseBlkMovementMode(raw);
  switch (mode) {
    case 'NONE':
      return undefined;
    case 'VTOL':
    case 'INF_UMU':
    case 'INF_JUMP':
    case 'INF_LEG':
      return mode;
    default:
      return 'OTHER';
  }
}

/**
 * Parse `<Turret>` tag (`BLKBattleArmorFile.java:146-156`) for slot capacity
 * and modularity. Single owner consumed by both critical-slot and mass rules.
 */
export function parseBattleArmorBlkTurret(
  rawTags: BattleArmorBlkSource['rawTags'],
): ParsedBATurretHeader {
  const turretRaw = readRawTagInsensitive(rawTags, 'Turret');
  if (turretRaw === undefined || turretRaw === '') {
    return { turretCapacity: 0, modularTurret: false };
  }
  const colon = turretRaw.indexOf(':');
  if (colon < 0) {
    return { turretCapacity: 0, modularTurret: false };
  }
  const sizeStr = turretRaw.slice(colon + 1).trim();
  if (!/^[+-]?\d+$/.test(sizeStr)) {
    return {
      turretCapacity: undefined,
      modularTurret: false,
      gap: `Invalid BattleArmor Turret size "${turretRaw}" (BLKBattleArmorFile.java:146-156)`,
    };
  }
  const lower = turretRaw.toLowerCase();
  return {
    turretCapacity: Number.parseInt(sizeStr, 10),
    modularTurret:
      lower.startsWith('modular') || lower.startsWith('configurable'),
  };
}

/** Parse and validate Battle Armor header fields from a parsed BLK document. */
export function parseBattleArmorBlkHeader(
  document: BattleArmorBlkSource,
): BAHeaderParseResult {
  if (document.unitType.trim().toLowerCase() !== 'battlearmor') {
    return {
      ok: false,
      unavailable: `Expected BattleArmor BLK unitType, got "${document.unitType}"`,
    };
  }

  const rawType = (
    document.type ??
    readRawTagInsensitive(document.rawTags, 'type') ??
    ''
  ).trim();
  let technology: IUnitTechnologyIdentity;
  try {
    technology = decodeBlkUnitTechnology(rawType, BA_HEADER_DECODE_YEAR);
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    return {
      ok: false,
      unavailable: `Unsupported BattleArmor BLK tech level "${rawType || '(missing)'}" (BLKFile.java:668-741)`,
    };
  }

  const isClanChassis = technology.chassisTechBase === TechBase.CLAN;
  const isMixedTech = technology.isMixedTech;
  const fallbackPrefix: 'Clan ' | 'IS ' =
    toCompoundTechLevel(technology) === T_CLAN_TW ? 'Clan ' : 'IS ';

  const isExoskeleton =
    readRawTagInsensitive(document.rawTags, 'exoskeleton')?.toLowerCase() ===
    'true';
  const clanExoWithoutHarJel =
    readRawTagInsensitive(
      document.rawTags,
      'clan_exo_without_harjel',
    )?.toLowerCase() === 'true';
  if (clanExoWithoutHarJel && !(isClanChassis && isExoskeleton)) {
    return {
      ok: false,
      unavailable:
        'Unexpected clan_exo_without_harjel on non-Clan or non-exoskeleton BattleArmor (BLKBattleArmorFile.java:73-79)',
    };
  }

  const { value: squadSize, gap: squadSizeGap } = readBoundedInt(
    document.trooperCount,
    document.rawTags,
    'trooper count',
    BA_SQUAD_SIZE_MIN,
    BA_SQUAD_SIZE_MAX,
    'Missing or invalid BattleArmor Trooper Count (expected integer 1-6 per BLKBattleArmorFile.java:81-84)',
  );

  const { value: rawWeightClass, gap: weightClassGap } = readBoundedInt(
    document.weightClass,
    document.rawTags,
    'weightclass',
    BATTLE_ARMOR_WEIGHT_CLASS_MIN_CODE,
    BATTLE_ARMOR_WEIGHT_CLASS_MAX_CODE,
    'Missing or invalid BattleArmor weightclass (expected integer 0-4 per BLKBattleArmorFile.java:86-90)',
  );
  const weightClass =
    rawWeightClass !== undefined && isBattleArmorWeightClassCode(rawWeightClass)
      ? rawWeightClass
      : undefined;

  const [firstArmor] = document.armor;
  const armorPerTrooper =
    document.armor.length === 1 &&
    firstArmor !== undefined &&
    Number.isSafeInteger(firstArmor) &&
    firstArmor >= 0
      ? firstArmor
      : undefined;
  const armorArrayGap =
    armorPerTrooper === undefined
      ? 'Missing or invalid BattleArmor armor array (expected length 1 integer >= 0 per BLKBattleArmorFile.java:122-137)'
      : undefined;

  const chassisRaw = (
    document.chassis ??
    readRawTagInsensitive(document.rawTags, 'chassis') ??
    ''
  )
    .trim()
    .toLowerCase();
  const isQuad =
    chassisRaw === 'quad' ? true : chassisRaw === 'biped' ? false : undefined;
  const chassisGap =
    isQuad === undefined
      ? `Missing or unsupported BattleArmor chassis "${chassisRaw || '(missing)'}" (BLKBattleArmorFile.java:92-102)`
      : undefined;

  const motionRaw = (
    document.motionType ??
    readRawTagInsensitive(document.rawTags, 'motion_type') ??
    ''
  ).trim();
  const motionMode = parseMotionMode(motionRaw);
  const motionGap =
    motionMode === undefined
      ? `Missing or invalid BattleArmor motion_type "${motionRaw || '(missing)'}" (BLKBattleArmorFile.java:104-111)`
      : undefined;

  const { value: cruiseMP, gap: cruiseGap } = readBoundedInt(
    document.cruiseMP,
    document.rawTags,
    'cruiseMP',
    0,
    Number.MAX_SAFE_INTEGER,
    'Missing or invalid BattleArmor cruiseMP (BLKBattleArmorFile.java:113-116)',
  );

  const jumpField = readBlkInteger(
    document.rawTags,
    'jumpingMP',
    document.jumpingMP,
  );
  const jumpingMP = !jumpField.present
    ? 0
    : jumpField.value !== undefined && jumpField.value >= 0
      ? jumpField.value
      : undefined;
  const jumpGap =
    jumpingMP === undefined
      ? 'Invalid BattleArmor jumpingMP (BLKBattleArmorFile.java:118-120)'
      : undefined;

  let structureWeight: number | undefined;
  let structureGap: string | undefined;
  if (
    weightClass !== undefined &&
    isQuad !== undefined &&
    motionMode !== undefined &&
    cruiseMP !== undefined &&
    jumpingMP !== undefined
  ) {
    structureWeight = computeBattleArmorStructureWeightTons({
      isClanChassis,
      clanExoWithoutHarJel,
      weightClass,
      isQuad,
      cruiseMP,
      jumpingMP,
      motionMode,
    });
    if (structureWeight === undefined) {
      structureGap = `Unsupported BattleArmor motive weight combination: motion_type=${motionRaw}, weightclass=${weightClass}`;
    }
  } else {
    structureGap =
      weightClassGap ?? chassisGap ?? motionGap ?? cruiseGap ?? jumpGap;
  }

  const armorTypeField = readBlkInteger(
    document.rawTags,
    'armor_type',
    document.armorType,
  );
  const armorTypeCode = armorTypeField.present ? armorTypeField.value : 28;
  const armorTypeGap =
    armorTypeCode === undefined
      ? 'Invalid BattleArmor armor_type tag'
      : undefined;

  const armorTechLevelField = readBlkInteger(
    document.rawTags,
    'armor_tech_level',
  );
  const armorTechField = readBlkInteger(
    document.rawTags,
    'armor_tech',
    document.armorTech,
  );
  const selectedArmorTech = armorTechLevelField.present
    ? armorTechLevelField
    : armorTechField;

  const turret = parseBattleArmorBlkTurret(document.rawTags);
  const miscTurretWeight =
    turret.turretCapacity !== undefined
      ? computeBattleArmorTurretWeightTons(
          turret.turretCapacity,
          turret.modularTurret,
        )
      : undefined;
  const miscTurretGap = turret.gap;

  return {
    ok: true,
    header: {
      isClanChassis,
      isMixedTech,
      fallbackPrefix,
      clanExoWithoutHarJel,
      squadSize,
      squadSizeGap,
      weightClass,
      weightClassGap,
      armorPerTrooper,
      armorArrayGap,
      isQuad,
      structureWeight,
      structureGap,
      armorTypeCode,
      armorTypeGap,
      armorTechLevel: selectedArmorTech.present
        ? selectedArmorTech.value
        : undefined,
      armorTechInvalid:
        selectedArmorTech.present && selectedArmorTech.value === undefined,
      turretCapacity: turret.turretCapacity,
      modularTurret: turret.modularTurret,
      turretGap: turret.gap,
      miscTurretWeight,
      miscTurretGap,
    },
  };
}
