/**
 * Aerospace & FixedWingSupport introduction-year validation consumer.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestAero.java:828-830` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestSupportVehicle.java:1221-1223` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestSmallCraft.java`, `TestAdvancedAerospace.java` (do NOT call `hasIncorrectIntroYear`)
 *   - `TestEntity.java:90,286-293,301-314,1471-1622` (`gameYear`, `getIntroYearMargin`,
 *     `hasIncorrectIntroYear`, `getIntroYearValidationYears`, `isIntroducedByValidationYear`)
 *   - `TestXMLOption.java:82-86,198-205` (`showIncorrectIntroYear = true`, `introYearMargin = 5`)
 *   - `Entity.java:351,1774-1829,1876-1886,1978-1983,2001-2008,17365-17370,17917-17926`
 *   - `BLKAeroSpaceFighterFile.java:110-165,201-265`, `BLKConvFighterFile.java:101-164,180-220`,
 *     `BLKFixedWingSupportFile.java:96-163,180-235`, `BLKFile.java:430-532,654-742,1950-1995`
 *   - `Engine.java:245-261,518-528,808-1101`
 */

import {
  findBlkField,
  readBlkFieldLines,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import {
  blkEngineName,
  isClanBlkEngine,
} from '@/services/conversion/blkEngineIdentity';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { javaEngineIntroduction } from '@/types/construction/EngineType';

import type { Source } from './sourceWeight';

import {
  equipmentIntroductionErrors,
  unitTechSideFromIdentity,
  type IUnitTechSide,
} from '../equipmentIntroduction';
import { mixedTechnologyErrors } from '../mixedTechnology';
import {
  decodeBlkUnitTechnology,
  UnitTechnologyDecodeError,
} from '../unitTechnology';
import {
  INTRO_YEAR_MARGIN,
  isExplicitValidationYear,
  isIntroducedByValidationYear,
  omniIntroductionErrors,
  resolveValidationYears,
} from '../validationYear';
import { vehicleEngineIntroYearErrors } from '../vehicle/introYear';
import { computeAerospaceEngineRating } from './engineRating';
import {
  isFixedWingSupportSource,
  resolveAerospaceChassisFamily,
} from './sourceFamily';
import {
  aerospaceArmorIntroErrors,
  aerospaceCockpitIntroErrors,
  COCKPIT_PRIMITIVE_CODE,
  COCKPIT_STANDARD_CODE,
  javaAerospaceCockpitIntroduction,
  type AerospaceIntroYearFamily,
} from './sourceIntroductionComponents';

export { javaAerospaceCockpitIntroduction };

const VGL_FACING_SUFFIX = /\s*\((?:FL|FR|RL|RR)\)$/i;

/**
 * Resolve the `hasIncorrectIntroYear` aerospace family (`TestAero` or
 * `TestSupportVehicle`). Explicitly excludes `SmallCraft`, `DropShip`,
 * `JumpShip`, `WarShip`, and `SpaceStation`.
 */
export function resolveIntroYearAerospaceFamily(
  unitType: string,
): AerospaceIntroYearFamily | undefined {
  if (isFixedWingSupportSource(unitType)) {
    return 'fixedWingSupport';
  }
  const family = resolveAerospaceChassisFamily(unitType);
  if (family === 'aerospaceFighter' || family === 'conventionalFighter') {
    return family;
  }
  const normalized = unitType
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (normalized === 'fixedwingsupport') return 'fixedWingSupport';
  if (normalized === 'aerospacefighter') return 'aerospaceFighter';
  if (normalized === 'convfighter' || normalized === 'conventionalfighter') {
    return 'conventionalFighter';
  }
  return undefined;
}

/**
 * Resolve `{ clan, mixed }` via `unitTechnology` (`BLKFile.java:654-742`),
 * falling back to `isClanSourceChassis` only for sparse non-BLK text labels.
 */
export function resolveAerospaceSourceTechSide(
  source: Pick<Source, 'type' | 'year'>,
): IUnitTechSide {
  const decodeYear = Number.isInteger(source.year) ? source.year : 3025;
  try {
    return unitTechSideFromIdentity(
      decodeBlkUnitTechnology(source.type, decodeYear),
    );
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    return {
      clan: isClanSourceChassis(source.type),
      mixed: /mixed/i.test(source.type),
    };
  }
}

function readOriginalBuildYear(source: Source): number | undefined {
  if (source.originalBuildYear !== undefined) {
    return source.originalBuildYear;
  }
  return readBlkInteger(source.rawTags, 'originalBuildYear').value;
}

function resolveSourceValidationYears(
  source: Source,
  validationYear?: number,
): readonly number[] | undefined {
  if (
    !isExplicitValidationYear(validationYear) &&
    !Number.isFinite(source.year)
  ) {
    return undefined;
  }
  return resolveValidationYears(
    source.year,
    readOriginalBuildYear(source),
    validationYear,
  );
}

function normalizeEquipmentMountLine(raw: string): string {
  const colonIdx = raw.indexOf(':');
  if (colonIdx === -1) {
    return raw.trim().replace(VGL_FACING_SUFFIX, '').trim();
  }
  const head = raw.slice(0, colonIdx).trim().replace(VGL_FACING_SUFFIX, '');
  return `${head.trim()}${raw.slice(colonIdx)}`;
}

/** Every equipment line of a source file, without gun facings. */
export function collectSourceEquipmentLines(source: Source): string[] {
  const fromTags = Object.entries(source.rawTags)
    .filter(([key]) => /equipment$/i.test(key))
    .flatMap(([, value]) =>
      Array.isArray(value) ? value : value.split(/\r?\n/),
    )
    .map(normalizeEquipmentMountLine)
    .filter(Boolean);
  if (fromTags.length > 0 || !source.equipmentByLocation) {
    return fromTags;
  }
  return Object.values(source.equipmentByLocation)
    .flat()
    .map(normalizeEquipmentMountLine)
    .filter(Boolean);
}

function aerospaceEngineIntroErrors(
  source: Source,
  family: AerospaceIntroYearFamily,
  years: readonly number[],
  unitTech: IUnitTechSide,
  validationYear?: number,
): string[] {
  const engineField = readBlkInteger(
    source.rawTags,
    'engine_type',
    source.engineType,
  );
  if (engineField.present && engineField.value === undefined) return [];
  const engineCode = engineField.value ?? 0;

  if (family === 'fixedWingSupport') {
    return vehicleEngineIntroYearErrors({
      year: source.year,
      originalBuildYear: readOriginalBuildYear(source),
      validationYear,
      engineCode,
      engineRating: 0,
      clanEngine: false,
      clan: unitTech.clan,
      mixed: unitTech.mixed,
      isSupportVehicle: true,
    });
  }

  const thrustField = readBlkInteger(
    source.rawTags,
    'SafeThrust',
    source.safeThrust,
  );
  if (
    !thrustField.present ||
    thrustField.value === undefined ||
    !Number.isFinite(source.tonnage) ||
    source.tonnage <= 0
  ) {
    return [];
  }

  const cockpitCode =
    family === 'aerospaceFighter'
      ? (readBlkInteger(source.rawTags, 'cockpit_type', source.cockpitType)
          .value ?? COCKPIT_STANDARD_CODE)
      : COCKPIT_STANDARD_CODE;
  const rating =
    family === 'aerospaceFighter'
      ? computeAerospaceEngineRating({
          family: 'aerospaceFighter',
          tonnage: source.tonnage,
          safeThrust: thrustField.value,
          primitiveCockpit: cockpitCode === COCKPIT_PRIMITIVE_CODE,
        })
      : computeAerospaceEngineRating({
          family: 'conventionalFighter',
          tonnage: source.tonnage,
          safeThrust: thrustField.value,
        });
  if (rating === undefined || rating < 0) return [];

  let blkName: string;
  try {
    blkName = blkEngineName(engineCode);
  } catch {
    return [];
  }

  const loaderUnitType =
    family === 'conventionalFighter' ? 'ConvFighter' : 'AeroSpaceFighter';
  const clanEngineTag = readBlkFieldLines(source.rawTags, 'clan_engine')[0];
  const clanEngine =
    clanEngineTag !== undefined
      ? isClanBlkEngine(loaderUnitType, source.type, clanEngineTag)
      : unitTech.clan;

  const intro = javaEngineIntroduction(
    blkName,
    rating,
    clanEngine,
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

/** Clan equipment an Introductory craft of any family may not carry. */
export function aerospaceSourceMixedTechnologyErrors(source: Source): string[] {
  let rulesLevel: string;
  try {
    rulesLevel = decodeBlkUnitTechnology(source.type, 3025).rulesLevel;
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    return [];
  }
  return mixedTechnologyErrors({
    rulesLevel,
    ...resolveAerospaceSourceTechSide(source),
    equipment: collectSourceEquipmentLines(source),
  });
}

/**
 * Equipment-only introduction-year check for `TestAero` & `FixedWingSupport`
 * (`TestEntity.java:1487-1512,1612-1622`). Only `TestAero:828` and
 * `TestSupportVehicle:1221` run it, not TestSmallCraft or TestAdvancedAerospace.
 */
export function validateAerospaceSourceEquipmentIntroYears(
  source: Source,
  validationYear?: number,
): string[] {
  if (!resolveIntroYearAerospaceFamily(source.unitType)) return [];
  const years = resolveSourceValidationYears(source, validationYear);
  if (!years) return [];
  const unitTech = resolveAerospaceSourceTechSide(source);
  return equipmentIntroductionErrors({
    equipment: collectSourceEquipmentLines(source),
    years,
    clan: unitTech.clan,
    mixed: unitTech.mixed,
    margin: INTRO_YEAR_MARGIN,
  });
}

/**
 * Full pinned `TestEntity.hasIncorrectIntroYear` consumer for `TestAero`
 * (`AeroSpaceFighter`, `ConvFighter`) and `TestSupportVehicle` (`FixedWingSupport`),
 * in Java order: Omni (`:1477-1486`) -> Equipment (`:1487-1512`) -> Armor
 * (`:1513-1554`) -> Cockpit (`:1555-1577`) -> Engine (`:1594-1607`).
 *
 * `SmallCraft`, `DropShip`, `JumpShip`, `WarShip`, and `SpaceStation` are
 * excluded because `TestSmallCraft` and `TestAdvancedAerospace` never call
 * `hasIncorrectIntroYear`.
 */
export function validateAerospaceSourceIntroYears(
  source: Source,
  validationYear?: number,
): string[] {
  const family = resolveIntroYearAerospaceFamily(source.unitType);
  if (!family) return [];
  const years = resolveSourceValidationYears(source, validationYear);
  if (!years) return [];
  const unitTech = resolveAerospaceSourceTechSide(source);
  const isOmni = findBlkField(source.rawTags, 'omni') !== undefined;

  return [
    ...omniIntroductionErrors({
      isOmni,
      years,
      clan: unitTech.clan,
      mixed: unitTech.mixed,
      isTank: false,
      margin: INTRO_YEAR_MARGIN,
    }),
    ...equipmentIntroductionErrors({
      equipment: collectSourceEquipmentLines(source),
      years,
      clan: unitTech.clan,
      mixed: unitTech.mixed,
      margin: INTRO_YEAR_MARGIN,
    }),
    ...aerospaceArmorIntroErrors(source, family, years, unitTech),
    ...aerospaceCockpitIntroErrors(source, family, years, unitTech),
    ...aerospaceEngineIntroErrors(
      source,
      family,
      years,
      unitTech,
      validationYear,
    ),
  ];
}
