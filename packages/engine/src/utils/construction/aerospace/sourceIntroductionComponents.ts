/**
 * Aerospace & FixedWingSupport armor and cockpit introduction-year checks.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestEntity.java:1513-1577` (armor, patchwork, and Aero cockpit checks)
 *   - `Aero.java:106-111,147,175,340-426,535-537,2270-2279` (`COCKPIT_TA`, `COCKPIT_STRING`)
 *   - `FixedWingSupport.java:64,131-133` (`isSupportVehicle() == true`)
 *   - `BLKAeroSpaceFighterFile.java:128-131,147-165`, `BLKConvFighterFile.java:124-129`,
 *     `BLKFixedWingSupportFile.java:108`, `BLKFile.java:484-532,1950-1995`
 */

import {
  findBlkField,
  readBlkFieldLines,
  readBlkArmorTechLevel,
  readSupportArmorTechLevel,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import {
  JAVA_DATE_ES,
  JAVA_PATCHWORK_ARMOR_CODE,
  getJavaArmorTechProgression,
  javaArmorIntroduction,
  javaPatchworkArmorIntroduction,
  resolveTechProgressionIntroDate,
  type JavaSideProgression,
} from '@/types/construction/ArmorType';
import {
  isSupportBarRating,
  barArmorTypeCode,
} from '@/types/construction/SupportArmorCodes';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import cockpitCodes from '@/types/formats/blk-aerospace-cockpit.json';

import type { IUnitTechSide } from '../equipmentIntroduction';
import type { Source } from './sourceWeight';

import {
  INTRO_YEAR_MARGIN,
  isIntroducedByValidationYear,
} from '../validationYear';

export type AerospaceIntroYearFamily =
  | 'aerospaceFighter'
  | 'conventionalFighter'
  | 'fixedWingSupport';

interface IAeroCockpitSpec {
  readonly name: string;
  readonly is?: JavaSideProgression;
  readonly clan?: JavaSideProgression;
}

export const COCKPIT_STANDARD_CODE = 0;
export const COCKPIT_PRIMITIVE_CODE = 3;

/**
 * Pinned `Aero.COCKPIT_TA` (`Aero.java:340-426`) and `Aero.COCKPIT_STRING`
 * (`Aero.java:106-111,2270-2279`), keyed by canonical `blk-aerospace-cockpit.json` names.
 */
const AERO_COCKPIT_SPECS_BY_KEY: Readonly<Record<string, IAeroCockpitSpec>> = {
  STANDARD: {
    name: 'Standard Cockpit',
    is: {
      prototype: { year: 2460, approximate: true },
      production: { year: 2470 },
      common: { year: 2491 },
    },
    clan: {
      prototype: { year: 2460, approximate: true },
      production: { year: 2470 },
      common: { year: 2491 },
    },
  },
  SMALL: {
    name: 'Small Cockpit',
    is: {
      prototype: { year: 3065, approximate: true },
      production: { year: 3070 },
      common: { year: 3080 },
    },
    clan: {
      common: { year: 3080 },
    },
  },
  COMMAND_CONSOLE: {
    name: 'Command Console',
    is: {
      prototype: { year: 2625, approximate: true },
      production: { year: 2631 },
    },
    clan: {
      prototype: { year: 2625, approximate: true },
      production: { year: 2631 },
    },
  },
  PRIMITIVE: {
    name: 'Primitive Cockpit',
    is: {
      prototype: { year: JAVA_DATE_ES },
      production: { year: 2300, approximate: true },
    },
    clan: {
      prototype: { year: JAVA_DATE_ES },
      production: { year: 2300 },
    },
  },
};

const AERO_COCKPIT_KEY_BY_CODE: ReadonlyMap<number, string> = new Map(
  Object.entries(cockpitCodes).map(([code, key]) => [Number(code), key]),
);

// BLKAeroSpaceFighterFile.java:161 (i = 0 .. locations() - 2); Aero.java:147.
const ASF_PATCHWORK_LOCATIONS = [
  'Nose',
  'Left Wing',
  'Right Wing',
  'Aft',
  'Wings',
] as const;

// BLKFile.java:488 (i = 1 .. locations() - 1); FixedWingSupport.java:64.
const FWS_PATCHWORK_LOCATIONS = [
  'Left Wing',
  'Right Wing',
  'Aft',
  'Wings',
  'Body',
] as const;

/**
 * Pinned `Aero.getCockpitTechAdvancement` + `Aero.getCockpitTypeString`
 * (`Aero.java:106-111,340-426,2270-2279`; `TestEntity.java:1558-1577`).
 */
export function javaAerospaceCockpitIntroduction(
  cockpitCode: number,
  clanUnit: boolean,
  mixed: boolean,
): { readonly name: string; readonly year: number } | undefined {
  if (!Number.isInteger(cockpitCode)) return undefined;
  const key = AERO_COCKPIT_KEY_BY_CODE.get(cockpitCode);
  const spec = key ? AERO_COCKPIT_SPECS_BY_KEY[key] : undefined;
  if (!spec) return undefined;
  const year = resolveTechProgressionIntroDate(spec, clanUnit, mixed);
  return year === undefined ? undefined : { name: spec.name, year };
}

function resolvePatchworkLocationClan(
  rawTags: Source['rawTags'],
  label: string,
  armorCode: number,
): boolean {
  const parsedLevel = parseJavaInt(
    readBlkFieldLines(rawTags, `${label}_armor_tech_level`)[0] ?? '',
  );
  if (parsedLevel !== undefined) return isClanTechLevel(parsedLevel);

  const rawTech = readBlkFieldLines(rawTags, `${label}_armor_tech`)[0];
  if (rawTech !== undefined) {
    const numeric = parseJavaInt(rawTech);
    if (numeric !== undefined) return isClanTechLevel(numeric);
    if (/^clan$/i.test(rawTech)) return true;
    if (/^inner\s*sphere$/i.test(rawTech)) return false;
  }
  // BLKAeroSpaceFighterFile.java:163 copies `<Loc>_armor_type` into armorTechLevel.
  return isClanTechLevel(armorCode);
}

function resolveUniformArmorClan(
  source: Source,
  family: AerospaceIntroYearFamily,
  unitClan: boolean,
): boolean | undefined {
  const level =
    family === 'fixedWingSupport'
      ? readSupportArmorTechLevel(source.rawTags)
      : readBlkArmorTechLevel(source.rawTags, source.armorTech);
  if (!level.present) return unitClan;
  return level.value === undefined ? undefined : isClanTechLevel(level.value);
}

/** Pinned `TestEntity.hasIncorrectIntroYear` armor & patchwork block (`:1513-1554`). */
export function aerospaceArmorIntroErrors(
  source: Source,
  family: AerospaceIntroYearFamily,
  years: readonly number[],
  unitTech: IUnitTechSide,
): string[] {
  const armorTypeField = readBlkInteger(
    source.rawTags,
    'armor_type',
    source.armorType,
  );
  if (armorTypeField.present && armorTypeField.value === undefined) {
    return [];
  }

  let armorCode: number | undefined;
  if (family === 'fixedWingSupport') {
    if (armorTypeField.present) {
      // BLKFile.java:501-525: explicit armor_type takes priority over barrating.
      armorCode = armorTypeField.value;
    } else {
      const barField = readBlkInteger(
        source.rawTags,
        'barrating',
        source.barRating,
      );
      if (barField.present && isSupportBarRating(barField.value)) {
        // BLKFile.java:501-513: when armor_type is absent, barrating selects
        // SV BAR 2..10 (codes 43..51), unregistered in EquipmentType.get so
        // hasIncorrectIntroYear emits no armor error.
        armorCode = barArmorTypeCode(barField.value);
      } else {
        return [];
      }
    }
  } else {
    armorCode = armorTypeField.value ?? 0;
  }

  if (armorCode === undefined) return [];

  if (armorCode === JAVA_PATCHWORK_ARMOR_CODE) {
    const errors: string[] = [];
    const patchwork = javaPatchworkArmorIntroduction(
      unitTech.clan,
      unitTech.mixed,
    );
    if (
      patchwork &&
      !isIntroducedByValidationYear(patchwork.year, years, INTRO_YEAR_MARGIN)
    ) {
      errors.push(
        `${patchwork.name} armor has intro date of ${patchwork.year}`,
      );
    }
    if (family === 'conventionalFighter') {
      // BLKConvFighterFile.java:124-129 has no per-location patchwork loader.
      return errors;
    }
    const locations =
      family === 'fixedWingSupport'
        ? FWS_PATCHWORK_LOCATIONS
        : ASF_PATCHWORK_LOCATIONS;
    const checked = new Set<string>();
    for (const label of locations) {
      if (
        family === 'fixedWingSupport' &&
        findBlkField(source.rawTags, `${label}_barrating`) !== undefined
      ) {
        continue;
      }
      const locCode = readBlkInteger(source.rawTags, `${label}_armor_type`);
      if (
        !locCode.present ||
        locCode.value === undefined ||
        locCode.value === JAVA_PATCHWORK_ARMOR_CODE
      ) {
        continue;
      }
      const locClanArmor =
        family === 'fixedWingSupport'
          ? unitTech.clan // BLKFile.java:498
          : resolvePatchworkLocationClan(source.rawTags, label, locCode.value);
      const intro = javaArmorIntroduction(
        locCode.value,
        locClanArmor,
        unitTech.clan,
        unitTech.mixed,
      );
      if (!intro) continue;
      // Deduplicate by resolved EquipmentType identity (TestEntity.java:1533-1538).
      const key =
        locCode.value === 14 || locCode.value === 34
          ? String(locCode.value)
          : `${locCode.value}:${locClanArmor}`;
      if (checked.has(key)) continue;
      checked.add(key);
      if (!isIntroducedByValidationYear(intro.year, years, INTRO_YEAR_MARGIN)) {
        errors.push(`${intro.name} armor has intro date of ${intro.year}`);
      }
    }
    return errors;
  }

  const rawClanArmor = resolveUniformArmorClan(source, family, unitTech.clan);
  if (rawClanArmor === undefined) return [];
  // BLKFile.java:1965-1995 (normalizeAllTechBaseArmor): non-mixed ALL-tech-base
  // armor normalizes its armorTechLevel to match the unit's side.
  const progression = getJavaArmorTechProgression(armorCode, rawClanArmor);
  const clanArmor =
    !unitTech.mixed && progression?.techBase === 'ALL'
      ? unitTech.clan
      : rawClanArmor;
  const intro = javaArmorIntroduction(
    armorCode,
    clanArmor,
    unitTech.clan,
    unitTech.mixed,
  );
  if (
    !intro ||
    isIntroducedByValidationYear(intro.year, years, INTRO_YEAR_MARGIN)
  ) {
    return [];
  }
  return [`${intro.name} armor has intro date of ${intro.year}`];
}

/** Pinned `TestEntity.hasIncorrectIntroYear` Aero cockpit block (`:1555-1577`). */
export function aerospaceCockpitIntroErrors(
  source: Source,
  family: AerospaceIntroYearFamily,
  years: readonly number[],
  unitTech: IUnitTechSide,
): string[] {
  // TestEntity.java:1558: `(entity instanceof Aero) && !entity.isSupportVehicle()`.
  if (family === 'fixedWingSupport') return [];

  let cockpitCode: number;
  if (family === 'conventionalFighter') {
    // BLKConvFighterFile never reads `<cockpit_type>` (Aero.java:175 default 0).
    cockpitCode = COCKPIT_STANDARD_CODE;
  } else {
    const field = readBlkInteger(
      source.rawTags,
      'cockpit_type',
      source.cockpitType,
    );
    if (field.present && field.value === undefined) return [];
    cockpitCode = field.value ?? COCKPIT_STANDARD_CODE;
  }

  const intro = javaAerospaceCockpitIntroduction(
    cockpitCode,
    unitTech.clan,
    unitTech.mixed,
  );
  if (
    !intro ||
    isIntroducedByValidationYear(intro.year, years, INTRO_YEAR_MARGIN)
  ) {
    return [];
  }
  return [`${intro.name} has intro date of ${intro.year}`];
}
