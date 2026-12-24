/**
 * Pinned `TestAero.availableSpace(Aero)` owner for native `AeroSpaceFighter`
 * and `ConvFighter` BLK documents.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestAero.java:102-112, 209-248` (`slotsPerArc`, `availableSpace`)
 *   - `ArmorType.java:70-82, 223-225, 260, 278, 355-2099` (`getFighterSlots`, `getPatchworkSlotsCVFtr`)
 *   - `Aero.java:86-93, 147` (`LOC_NOSE..LOC_AFT`, location names)
 *   - `BLKAeroSpaceFighterFile.java:147-165` (uniform & patchwork armor loading)
 *   - `BLKConvFighterFile.java:118-129` (`LARGE_ENGINE` threshold `rating > 400`, uniform armor)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { readBlkFieldLines } from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE } from '@/types/construction/ArmorIntroduction';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { entryAt } from '@/utils/indexed';

import { hasKnownChassisTechBase } from './aerospacePayloadLookup';
import { getAerospaceSlotsPerArc } from './aerospaceVariableMass';
import { computeAerospaceEngineRating } from './engineRating';
import {
  resolveAerospaceChassisFamily,
  type AerospaceFighterChassisFamily,
} from './sourceFamily';

export type TestAeroFiringArc = 'Nose' | 'Left Wing' | 'Right Wing' | 'Aft';

/** Exact `Aero.java:86-89` firing arc order (`LOC_NOSE=0 .. LOC_AFT=3`). */
const TEST_AERO_FIRING_ARCS: readonly TestAeroFiringArc[] = [
  'Nose',
  'Left Wing',
  'Right Wing',
  'Aft',
];

/** Exact `TestAero.java:744-753` check order (`LOC_AFT` down to `LOC_NOSE`). */
export const TEST_AERO_CHECK_ORDER: readonly TestAeroFiringArc[] = [
  'Aft',
  'Right Wing',
  'Left Wing',
  'Nose',
];

export type TestAeroAvailableSpace = {
  readonly [K in TestAeroFiringArc]: number | undefined;
};

export interface TestAeroAvailableSpaceOptions {
  readonly family?: AerospaceFighterChassisFamily;
  readonly hasBlueShield?: boolean;
}

export interface TestAeroAvailableSpaceResult {
  readonly availableSpace?: TestAeroAvailableSpace;
  readonly gaps: readonly string[];
}

export type TestAeroArmorSpaceSource = Pick<
  IBlkDocument,
  'unitType' | 'tonnage' | 'type' | 'rawTags'
> &
  Partial<Pick<IBlkDocument, 'armorType' | 'armorTech' | 'safeThrust'>>;

const T_ARMOR_STANDARD = 0;
const T_ARMOR_PATCHWORK = 7;

/**
 * `ArmorType.getFighterSlots()` `[IS, Clan]` per pinned `ArmorType.java:355-2099`.
 * Single-side armors mirror per `ArmorType.of` fallback (`ArmorType.java:75-79`).
 */
const FIGHTER_ARMOR_SLOTS: Readonly<Record<number, readonly [number, number]>> =
  {
    0: [0, 0], // T_ARMOR_STANDARD (:378)
    1: [0, 0], // T_ARMOR_FERRO_FIBROUS (:416,:449)
    2: [3, 1], // T_ARMOR_REACTIVE (:800,:833) — IS=3, Clan=1
    3: [1, 1], // T_ARMOR_REFLECTIVE (:865,:898)
    4: [0, 0], // T_ARMOR_HARDENED (:947)
    5: [0, 0], // T_ARMOR_LIGHT_FERRO (:481)
    6: [0, 0], // T_ARMOR_HEAVY_FERRO (:512)
    8: [0, 0], // T_ARMOR_STEALTH (:982)
    9: [0, 0], // T_ARMOR_FERRO_FIBROUS_PROTO (:539)
    10: [0, 0], // T_ARMOR_COMMERCIAL (:687)
    11: [0, 0], // T_ARMOR_LC_FERRO_CARBIDE
    12: [0, 0], // T_ARMOR_LC_LAMELLOR_FERRO_CARBIDE
    13: [0, 0], // T_ARMOR_LC_FERRO_IMP
    14: [0, 0], // T_ARMOR_INDUSTRIAL (:717)
    15: [0, 0], // T_ARMOR_HEAVY_INDUSTRIAL (:739)
    16: [2, 2], // T_ARMOR_FERRO_LAMELLOR (:1026)
    17: [0, 0], // T_ARMOR_PRIMITIVE (:760)
    18: [0, 0], // T_ARMOR_EDP (:1415)
    19: [2, 2], // T_ARMOR_ALUM (:552,:579)
    20: [4, 4], // T_ARMOR_HEAVY_ALUM (:627)
    21: [1, 1], // T_ARMOR_LIGHT_ALUM (:603)
    22: [2, 2], // T_ARMOR_STEALTH_VEHICLE (:997)
    23: [0, 0], // T_ARMOR_ANTI_PENETRATIVE_ABLATION (:1130)
    24: [0, 0], // T_ARMOR_HEAT_DISSIPATING (:1072)
    25: [0, 0], // T_ARMOR_IMPACT_RESISTANT (:1099)
    26: [2, 2], // T_ARMOR_BALLISTIC_REINFORCED (:1145)
    27: [3, 3], // T_ARMOR_FERRO_ALUM_PROTO (:651)
    [JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE]: [0, 0], // T_ARMOR_PRIMITIVE_FIGHTER (:783)
    40: [0, 0], // T_ARMOR_PRIMITIVE_AERO (:1366)
    41: [0, 0], // T_ARMOR_AEROSPACE (:1185,:1206)
  };

/**
 * `ArmorType.getPatchworkSlotsCVFtr()` per pinned `ArmorType.java:355-1163`.
 * Non-zero entries only; all other valid codes in `FIGHTER_ARMOR_SLOTS` cost 0.
 */
const PATCHWORK_SLOTS_CV_FTR: Readonly<Record<number, number>> = {
  1: 1, // T_ARMOR_FERRO_FIBROUS (:396,:434)
  2: 1, // T_ARMOR_REACTIVE (:802,:835)
  3: 1, // T_ARMOR_REFLECTIVE (:867,:900)
  5: 1, // T_ARMOR_LIGHT_FERRO (:467)
  6: 2, // T_ARMOR_HEAVY_FERRO (:498)
  8: 1, // T_ARMOR_STEALTH (:962)
  9: 1, // T_ARMOR_FERRO_FIBROUS_PROTO (:529)
  16: 1, // T_ARMOR_FERRO_LAMELLOR (:1028)
  19: 1, // T_ARMOR_ALUM (:553,:580)
  20: 2, // T_ARMOR_HEAVY_ALUM (:628)
  21: 1, // T_ARMOR_LIGHT_ALUM (:604)
  22: 1, // T_ARMOR_STEALTH_VEHICLE (:998)
  23: 1, // T_ARMOR_ANTI_PENETRATIVE_ABLATION (:1115)
  26: 1, // T_ARMOR_BALLISTIC_REINFORCED (:1147)
  27: 1, // T_ARMOR_FERRO_ALUM_PROTO (:652)
};

function readTagString(
  rawTags: Record<string, string | string[]>,
  key: string,
): string | undefined {
  return readBlkFieldLines(rawTags, key)[0];
}

function resolveUniformArmorClanSide(
  source: TestAeroArmorSpaceSource,
):
  | { readonly ok: true; readonly clan: boolean }
  | { readonly ok: false; readonly reason: string } {
  const rawLevel = readTagString(source.rawTags, 'armor_tech_level');
  if (rawLevel !== undefined) {
    const level = parseJavaInt(rawLevel);
    return level === undefined
      ? { ok: false, reason: `Invalid armor_tech_level tag: ${rawLevel}` }
      : { ok: true, clan: isClanTechLevel(level) };
  }
  if (source.armorTech !== undefined) {
    return Number.isInteger(source.armorTech)
      ? { ok: true, clan: isClanTechLevel(source.armorTech) }
      : { ok: false, reason: `Invalid armorTech value: ${source.armorTech}` };
  }
  const rawTech = readTagString(source.rawTags, 'armor_tech');
  if (rawTech !== undefined) {
    const level = parseJavaInt(rawTech);
    return level === undefined
      ? { ok: false, reason: `Invalid armor_tech tag: ${rawTech}` }
      : { ok: true, clan: isClanTechLevel(level) };
  }
  if (!hasKnownChassisTechBase(source.type)) {
    return {
      ok: false,
      reason: `Cannot determine armor tech side for unknown chassis type "${source.type}"`,
    };
  }
  return { ok: true, clan: isClanSourceChassis(source.type) };
}

function resolveArmorCode(
  source: TestAeroArmorSpaceSource,
):
  | { readonly ok: true; readonly code: number }
  | { readonly ok: false; readonly reason: string } {
  const rawArmorTag = readTagString(source.rawTags, 'armor_type');
  if (rawArmorTag !== undefined) {
    const parsed = parseJavaInt(rawArmorTag);
    if (parsed === undefined) {
      return { ok: false, reason: `Invalid armor_type tag: ${rawArmorTag}` };
    }
    return { ok: true, code: parsed };
  }
  if (source.armorType !== undefined) {
    return Number.isInteger(source.armorType)
      ? { ok: true, code: source.armorType }
      : { ok: false, reason: `Invalid armorType value: ${source.armorType}` };
  }
  return { ok: true, code: T_ARMOR_STANDARD };
}

/**
 * Compute pinned `TestAero.availableSpace(Aero)` per firing arc.
 *
 * Returns explicit `gaps` (and `undefined` for affected arc(s)) whenever
 * required armor, tech-side, or ConvFighter `LARGE_ENGINE` inputs are missing
 * or invalid — never guesses missing inputs.
 */
export function computeTestAeroAvailableSpace(
  source: TestAeroArmorSpaceSource,
  options: TestAeroAvailableSpaceOptions = {},
): TestAeroAvailableSpaceResult {
  const resolvedFamily =
    options.family ?? resolveAerospaceChassisFamily(source.unitType);
  if (
    resolvedFamily !== 'aerospaceFighter' &&
    resolvedFamily !== 'conventionalFighter'
  ) {
    return {
      gaps: [`UnitType "${source.unitType}" is not a TestAero fighter family`],
    };
  }

  const baseSlots = getAerospaceSlotsPerArc(resolvedFamily);
  const avail: Array<number | undefined> = [
    baseSlots,
    baseSlots,
    baseSlots,
    baseSlots,
  ];
  const gaps: string[] = [];

  const armorCodeResult = resolveArmorCode(source);
  if (!armorCodeResult.ok) {
    return { gaps: [armorCodeResult.reason] };
  }
  const armorCode = armorCodeResult.code;

  if (armorCode === T_ARMOR_PATCHWORK) {
    if (resolvedFamily !== 'aerospaceFighter') {
      return {
        gaps: [
          'Patchwork armor (armor_type 7) is only supported on AeroSpaceFighter (BLKAeroSpaceFighterFile.java:148-165)',
        ],
      };
    }
    // TestAero.java:229-234: per-arc patchworkSlotsCVFtr deduction.
    for (let loc = 0; loc < TEST_AERO_FIRING_ARCS.length; loc++) {
      const arcLabel = TEST_AERO_FIRING_ARCS[loc];
      const tagKey = `${arcLabel}_armor_type`;
      const rawArcCode = readTagString(source.rawTags, tagKey);
      const arcCode =
        rawArcCode === undefined ? undefined : parseJavaInt(rawArcCode);
      if (
        arcCode === undefined ||
        arcCode === T_ARMOR_PATCHWORK ||
        !Object.hasOwn(FIGHTER_ARMOR_SLOTS, arcCode)
      ) {
        avail[loc] = undefined;
        gaps.push(`Missing or unsupported patchwork armor tag <${tagKey}>`);
        continue;
      }
      const deduction = PATCHWORK_SLOTS_CV_FTR[arcCode] ?? 0;
      avail[loc] = (avail[loc] ?? baseSlots) - deduction;
    }
  } else {
    if (!Object.hasOwn(FIGHTER_ARMOR_SLOTS, armorCode)) {
      return {
        gaps: [`Unsupported TestAero armor_type ${armorCode} for slot limits`],
      };
    }
    const pair = entryAt(FIGHTER_ARMOR_SLOTS, armorCode);
    let spaceUsedByArmor = pair[0];
    if (pair[0] !== pair[1]) {
      const clanSide = resolveUniformArmorClanSide(source);
      if (!clanSide.ok) {
        return { gaps: [clanSide.reason] };
      }
      spaceUsedByArmor = clanSide.clan ? pair[1] : pair[0];
    }
    // TestAero.java:219-228: 2-slot armor starts at LOC_RIGHT_WING (2); all others at LOC_AFT (3).
    let loc = spaceUsedByArmor !== 2 ? 3 : 2;
    while (spaceUsedByArmor > 0) {
      avail[loc] = (avail[loc] ?? baseSlots) - 1;
      spaceUsedByArmor--;
      loc--;
      if (loc < 0) {
        loc = 3;
      }
    }
  }

  // TestAero.java:236-240: Blue Shield particle field damper takes 1 slot in each arc.
  if (options.hasBlueShield) {
    for (let i = 0; i < avail.length; i++) {
      if (avail[i] !== undefined) {
        avail[i] = avail[i]! - 1;
      }
    }
  }

  // TestAero.java:243-246 + BLKConvFighterFile.java:118-121:
  // ConvFighter with LARGE_ENGINE (rating = SafeThrust * (int) tonnage > 400) loses 1 Aft slot.
  if (resolvedFamily === 'conventionalFighter') {
    const validTonnage = Number.isFinite(source.tonnage) && source.tonnage > 0;
    const validThrust =
      source.safeThrust !== undefined &&
      Number.isInteger(source.safeThrust) &&
      source.safeThrust >= 0;
    if (!validTonnage || !validThrust) {
      avail[3] = undefined;
      gaps.push(
        'Missing or invalid ConvFighter tonnage/SafeThrust for LARGE_ENGINE Aft slot deduction',
      );
    } else {
      const rating = computeAerospaceEngineRating({
        family: 'conventionalFighter',
        tonnage: source.tonnage,
        safeThrust: source.safeThrust!,
      });
      if (rating === undefined) {
        avail[3] = undefined;
        gaps.push(
          'Unable to compute ConvFighter engine rating for LARGE_ENGINE Aft slot deduction',
        );
      } else if (rating > 400 && avail[3] !== undefined) {
        avail[3] = avail[3]! - 1;
      }
    }
  }

  return {
    availableSpace: {
      Nose: avail[0],
      'Left Wing': avail[1],
      'Right Wing': avail[2],
      Aft: avail[3],
    },
    gaps,
  };
}
