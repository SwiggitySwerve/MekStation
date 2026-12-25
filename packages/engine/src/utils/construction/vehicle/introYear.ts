import type { IUnitTechnologyIdentity } from '@/utils/construction/unitTechnology';

/**
 * Vehicle introduction-year validation rules for Combat Vehicles (`TestTank`),
 * VTOLs (`TestTank`), and Ground Support Vehicles (`TestSupportVehicle`).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestTank.java:426-428` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestSupportVehicle.java:1221-1223` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestEntity.java:90,286-293,301-314,1471-1622` (`gameYear`, `getIntroYearMargin`,
 *     `hasIncorrectIntroYear`, `getIntroYearValidationYears`, `isIntroducedByValidationYear`)
 *   - `TestXMLOption.java:82-86,198-205` (`showIncorrectIntroYear = true`, `introYearMargin = 5`)
 *   - `Entity.java:351,1774-1829,1876-1886,1978-1983,2001-2008,17365-17370,17917-17926`
 *   - `Engine.java:245-259,518-528,808-1101` (`SUPPORT_VEE_ENGINE` vs combat engines)
 *   - `BLKTankFile.java:143-166,240-242`, `BLKVTOLFile.java:94-114,174-176`,
 *     `BLKSupportTankFile.java:99-107,169-171`, `BLKSupportVTOLFile.java:99-107,165-167`,
 *     `BLKLargeSupportTankFile.java:99-110,171-173`, `BLKFile.java:80-93,538-570,654-742`
 */
import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import {
  JAVA_PATCHWORK_ARMOR_CODE,
  javaArmorIntroduction,
  javaPatchworkArmorIntroduction,
} from '@/types/construction/ArmorType';
import { javaEngineIntroduction } from '@/types/construction/EngineType';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  equipmentIntroductionErrors,
  unitTechSideFromIdentity,
  type IUnitTechSide,
} from '@/utils/construction/equipmentIntroduction';
import {
  INTRO_YEAR_MARGIN,
  isExplicitValidationYear,
  isIntroducedByValidationYear,
  omniIntroductionErrors,
  resolveValidationYears,
} from '@/utils/construction/validationYear';

import { resolveVehicleClanArmor } from './armor';
import { supportEngineInfo } from './supportEngineIdentity';

/** Minimal lossless technology identity slice consumed from `IBaseUnit.sourceTechnology`. */
export type VehicleSourceTechnologySlice = Pick<
  IUnitTechnologyIdentity,
  'chassisTechBase' | 'isMixedTech'
>;

/** Per-location armor code/tech-level entry for Patchwork armor (`armorCode === 7`). */
export interface VehiclePatchworkLocationArmor {
  readonly armorCode: number;
  /** BLK `<Location>_armor_tech`; absent falls back to unit chassis side. */
  readonly armorTechLevel?: number;
}

/**
 * Resolve `{ clan, mixed }` for a vehicle, preferring lossless `sourceTechnology`
 * (`BLKFile.java:654-742`, `Entity.java:1978-1983,2001-2008`) over binary/text
 * `techBase` so native parsed Mixed-tech BLK units never lose `isMixedTech`,
 * while sparse editor/test projections with text `techBase` keep working.
 */
export function resolveVehicleTechSide(source: {
  readonly techBase: string;
  readonly sourceTechnology?: VehicleSourceTechnologySlice;
}): IUnitTechSide {
  if (source.sourceTechnology !== undefined) {
    return unitTechSideFromIdentity(source.sourceTechnology);
  }
  const text = String(source.techBase);
  return {
    clan: /clan/i.test(text),
    mixed: /mixed/i.test(text),
  };
}

function resolveVehicleValidationYears(
  unitYear: number,
  originalBuildYear?: number,
  validationYear?: number,
): readonly number[] | undefined {
  if (!isExplicitValidationYear(validationYear) && !Number.isFinite(unitYear)) {
    return undefined;
  }
  return resolveValidationYears(unitYear, originalBuildYear, validationYear);
}

export interface VehicleOmniIntroYearSource {
  readonly year: number;
  readonly originalBuildYear?: number;
  readonly validationYear?: number;
  readonly isOmni?: boolean;
  readonly clan: boolean;
  readonly mixed: boolean;
}

/**
 * Vehicle Omni technology intro-year check (`TestEntity.java:1477-1486`;
 * `Entity.java:1774-1818,1876-1882`: `Tank`, `VTOL`, `SupportTank`,
 * `SupportVTOL`, and `LargeSupportTank` are all `instanceof Tank`, so all use
 * `TA_OMNI_VEHICLE`: IS `3003`, Clan/Mixed `2849`).
 */
export function vehicleOmniIntroYearErrors(
  source: VehicleOmniIntroYearSource,
): string[] {
  if (source.isOmni !== true) return [];
  const years = resolveVehicleValidationYears(
    source.year,
    source.originalBuildYear,
    source.validationYear,
  );
  if (!years) return [];
  return omniIntroductionErrors({
    isOmni: true,
    years,
    clan: source.clan,
    mixed: source.mixed,
    isTank: true,
    margin: INTRO_YEAR_MARGIN,
  });
}

/**
 * Vehicle equipment intro-year check (`TestEntity.java:1487-1512,1612-1622`),
 * called by both `TestTank` (`:426`) and `TestSupportVehicle` (`:1221`).
 */
export function vehicleEquipmentIntroYearErrors(
  source: {
    readonly metadata: { readonly year: number };
    readonly originalBuildYear?: number;
    readonly equipment: readonly { readonly equipmentId: string }[];
    readonly techBase: string;
    readonly sourceTechnology?: VehicleSourceTechnologySlice;
  },
  validationYear?: number,
): string[] {
  const years = resolveVehicleValidationYears(
    source.metadata.year,
    source.originalBuildYear,
    validationYear,
  );
  if (!years) return [];
  const { clan, mixed } = resolveVehicleTechSide(source);
  return equipmentIntroductionErrors({
    equipment: source.equipment.map((mount) => mount.equipmentId),
    years,
    clan,
    mixed,
    margin: INTRO_YEAR_MARGIN,
  });
}

export interface VehicleIntroYearSource {
  readonly year: number;
  readonly originalBuildYear?: number;
  readonly validationYear?: number;
  readonly armorCode: number;
  /** BLK `armor_tech_level`; absent means the unit's own side (BLKTankFile.java:291-298). */
  readonly armorTechLevel?: number;
  /** Optional per-location armor specs when `armorCode === JAVA_PATCHWORK_ARMOR_CODE` (7). */
  readonly patchworkArmors?: readonly VehiclePatchworkLocationArmor[];
  readonly clan: boolean;
  readonly mixed: boolean;
}

/**
 * Vehicle armor intro-year check (`TestEntity.java:1513-1554,1612-1622`).
 * Covers uniform armor via `javaArmorIntroduction` (skipping unregistered
 * Standard `0` and Support Vehicle BAR `43..51` codes) and Patchwork (`7`)
 * via `javaPatchworkArmorIntroduction` plus deduplicated per-location armors
 * when supplied.
 */
export function vehicleArmorIntroYearErrors(
  source: VehicleIntroYearSource,
): string[] {
  const years = resolveVehicleValidationYears(
    source.year,
    source.originalBuildYear,
    source.validationYear,
  );
  if (!years) return [];

  if (source.armorCode === JAVA_PATCHWORK_ARMOR_CODE) {
    const errors: string[] = [];
    const patchwork = javaPatchworkArmorIntroduction(source.clan, source.mixed);
    if (
      patchwork &&
      !isIntroducedByValidationYear(patchwork.year, years, INTRO_YEAR_MARGIN)
    ) {
      errors.push(
        `${patchwork.name} armor has intro date of ${patchwork.year}`,
      );
    }
    if (source.patchworkArmors?.length) {
      const checked = new Set<string>();
      for (const loc of source.patchworkArmors) {
        if (loc.armorCode === JAVA_PATCHWORK_ARMOR_CODE) continue;
        const locClanArmor = resolveVehicleClanArmor(
          loc.armorTechLevel,
          source.clan,
        );
        const intro = javaArmorIntroduction(
          loc.armorCode,
          locClanArmor,
          source.clan,
          source.mixed,
        );
        if (!intro) continue;
        // Deduplicate by resolved EquipmentType identity (TestEntity.java:1533-1538);
        // code 14 (Industrial structure collision) and code 34 (Clan alias) resolve to
        // one EquipmentType regardless of side prefix.
        const key =
          loc.armorCode === 14 || loc.armorCode === 34
            ? String(loc.armorCode)
            : `${loc.armorCode}:${locClanArmor}`;
        if (checked.has(key)) continue;
        checked.add(key);
        if (
          !isIntroducedByValidationYear(intro.year, years, INTRO_YEAR_MARGIN)
        ) {
          errors.push(`${intro.name} armor has intro date of ${intro.year}`);
        }
      }
    }
    return errors;
  }

  const clanArmor = resolveVehicleClanArmor(source.armorTechLevel, source.clan);
  const intro = javaArmorIntroduction(
    source.armorCode,
    clanArmor,
    source.clan,
    source.mixed,
  );
  if (
    !intro ||
    isIntroducedByValidationYear(intro.year, years, INTRO_YEAR_MARGIN)
  )
    return [];
  return [`${intro.name} armor has intro date of ${intro.year}`];
}

export interface VehicleEngineIntroYearSource {
  readonly year: number;
  readonly originalBuildYear?: number;
  readonly validationYear?: number;
  /** BLK engine_type code (blkEngineIdentity). */
  readonly engineCode: number;
  readonly engineRating: number;
  readonly clanEngine: boolean;
  readonly clan: boolean;
  readonly mixed: boolean;
  /**
   * True for support vehicles (`Engine.SUPPORT_VEE_ENGINE`), which use
   * `SUPPORT_*_TA` (`Engine.java:245-259,957-1101`) and omit the rating prefix
   * in `Engine.getShortEngineName()` (`Engine.java:520-521`).
   */
  readonly isSupportVehicle?: boolean;
}

/**
 * Vehicle engine intro-year check (`TestEntity.java:1594-1607,1612-1622`).
 */
export function vehicleEngineIntroYearErrors(
  source: VehicleEngineIntroYearSource,
): string[] {
  const years = resolveVehicleValidationYears(
    source.year,
    source.originalBuildYear,
    source.validationYear,
  );
  if (!years) return [];

  let name: string;
  try {
    name = blkEngineName(source.engineCode);
  } catch {
    return []; // An unsupported code is already a parse error.
  }

  const intro = source.isSupportVehicle
    ? supportEngineInfo(name)
    : javaEngineIntroduction(
        name,
        source.engineRating,
        source.clanEngine,
        source.clan,
        source.mixed,
      );
  if (
    !intro ||
    isIntroducedByValidationYear(intro.year, years, INTRO_YEAR_MARGIN)
  )
    return [];
  return [`${intro.name} has intro date of ${intro.year}`];
}

/** Input slice accepted by `vehicleIntroYearErrors` across Tank, VTOL, and Support Vehicle. */
export interface VehicleIntroYearUnit {
  readonly unitType:
    | UnitType.VEHICLE
    | UnitType.VTOL
    | UnitType.SUPPORT_VEHICLE;
  readonly metadata: { readonly year: number };
  readonly originalBuildYear?: number;
  readonly techBase: string;
  readonly sourceTechnology?: VehicleSourceTechnologySlice;
  readonly isOmni?: boolean;
  readonly equipment: readonly { readonly equipmentId: string }[];
  readonly armorType: number;
  readonly armorTechLevel?: number;
  readonly patchworkArmors?: readonly VehiclePatchworkLocationArmor[];
  readonly engineType: number;
  readonly engineRating: number;
  readonly clanEngine?: boolean;
}

/**
 * Complete vehicle `TestEntity.hasIncorrectIntroYear` check in pinned Java order:
 * Omni (`:1477-1486`) -> Equipment (`:1487-1512`) -> Armor (`:1513-1554`) ->
 * Engine (`:1594-1607`).
 */
export function vehicleIntroYearErrors(
  unit: VehicleIntroYearUnit,
  validationYear?: number,
): string[] {
  const { clan, mixed } = resolveVehicleTechSide(unit);
  const year = unit.metadata.year;
  const originalBuildYear = unit.originalBuildYear;
  const isSupportVehicle = unit.unitType === UnitType.SUPPORT_VEHICLE;
  // Absent `clan_engine` inherits chassis side (`BLKTankFile.java:145-151`,
  // `BLKVTOLFile.java:96-102`).
  const clanEngine = unit.clanEngine ?? clan;

  return [
    ...vehicleOmniIntroYearErrors({
      year,
      originalBuildYear,
      validationYear,
      isOmni: unit.isOmni,
      clan,
      mixed,
    }),
    ...vehicleEquipmentIntroYearErrors(unit, validationYear),
    ...vehicleArmorIntroYearErrors({
      year,
      originalBuildYear,
      validationYear,
      armorCode: unit.armorType,
      armorTechLevel: unit.armorTechLevel,
      patchworkArmors: unit.patchworkArmors,
      clan,
      mixed,
    }),
    ...vehicleEngineIntroYearErrors({
      year,
      originalBuildYear,
      validationYear,
      engineCode: unit.engineType,
      engineRating: unit.engineRating,
      clanEngine,
      clan,
      mixed,
      isSupportVehicle,
    }),
  ];
}
