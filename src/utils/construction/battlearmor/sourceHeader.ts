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
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';

import {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
  type BattleArmorMotionMode,
} from './sourceStructure';

export {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
  type BattleArmorMotionMode,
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

export interface ParsedBAHeader {
  readonly isClanChassis: boolean;
  readonly isMixedTech: boolean;
  readonly fallbackPrefix: 'Clan ' | 'IS ';
  readonly clanExoWithoutHarJel: boolean;
  readonly squadSize?: number;
  readonly squadSizeGap?: string;
  readonly weightClass?: number;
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
  readonly miscTurretWeight?: number;
  readonly miscTurretGap?: string;
}

export type BAHeaderParseResult =
  | { readonly ok: true; readonly header: ParsedBAHeader }
  | { readonly ok: false; readonly unavailable: string };

// BLKFile.java:668-735 supported tech header strings.
const SUPPORTED_BLK_TYPES = new Set([
  'IS',
  'IS Level 1',
  'IS Level 2',
  'IS Level 3',
  'IS Level 4',
  'IS Level 5',
  'Clan',
  'Clan Level 2',
  'Clan Level 3',
  'Clan Level 4',
  'Clan Level 5',
  'Mixed (IS Chassis)',
  'Mixed (IS Chassis) Advanced',
  'Mixed (IS Chassis) Experimental',
  'Mixed (IS Chassis) Unofficial',
  'Mixed (Clan Chassis)',
  'Mixed (Clan Chassis) Advanced',
  'Mixed (Clan Chassis) Experimental',
  'Mixed (Clan Chassis) Unofficial',
]);

// BLKFile.java:691-693,720-722 -> TechConstants.T_CLAN_TW (governs BLKBattleArmorFile.java:205).
const CLAN_TW_BLK_TYPES = new Set([
  'Clan',
  'Clan Level 2',
  'Mixed (Clan Chassis)',
]);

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
  if (!SUPPORTED_BLK_TYPES.has(rawType)) {
    return {
      ok: false,
      unavailable: `Unsupported BattleArmor BLK tech level "${rawType || '(missing)'}" (BLKFile.java:668-741)`,
    };
  }

  const isClanChassis = isClanSourceChassis(rawType);
  const isMixedTech = /^Mixed\s*\(/i.test(rawType);
  const fallbackPrefix: 'Clan ' | 'IS ' = CLAN_TW_BLK_TYPES.has(rawType)
    ? 'Clan '
    : 'IS ';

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
    1,
    6,
    'Missing or invalid BattleArmor Trooper Count (expected integer 1-6 per BLKBattleArmorFile.java:81-84)',
  );

  const { value: weightClass, gap: weightClassGap } = readBoundedInt(
    document.weightClass,
    document.rawTags,
    'weightclass',
    0,
    4,
    'Missing or invalid BattleArmor weightclass (expected integer 0-4 per BLKBattleArmorFile.java:86-90)',
  );

  const armorPerTrooper =
    document.armor.length === 1 &&
    Number.isSafeInteger(document.armor[0]) &&
    document.armor[0] >= 0
      ? document.armor[0]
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

  const turretRaw = readRawTagInsensitive(document.rawTags, 'Turret');
  let miscTurretWeight: number | undefined = 0;
  let miscTurretGap: string | undefined;
  if (turretRaw !== undefined && turretRaw !== '') {
    const colon = turretRaw.indexOf(':');
    if (colon >= 0) {
      const sizeStr = turretRaw.slice(colon + 1).trim();
      if (!/^[+-]?\d+$/.test(sizeStr)) {
        miscTurretWeight = undefined;
        miscTurretGap = `Invalid BattleArmor Turret size "${turretRaw}" (BLKBattleArmorFile.java:146-156)`;
      } else {
        const turretSize = Number.parseInt(sizeStr, 10);
        const lower = turretRaw.toLowerCase();
        const modular =
          lower.startsWith('modular') || lower.startsWith('configurable');
        miscTurretWeight = computeBattleArmorTurretWeightTons(
          turretSize,
          modular,
        );
      }
    }
  }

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
      miscTurretWeight,
      miscTurretGap,
    },
  };
}
