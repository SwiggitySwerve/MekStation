/**
 * The Battle Armor and ProtoMech source checks share the same sequence.
 * MegaMek 48fcb2f64 TestEntity.java:1471-1554,1612-1622, BLKFile.java:654-742,1950-1988.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';

import {
  readBlkFieldLines,
  readBlkArmorTechLevel,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import {
  getJavaArmorTechProgression,
  javaArmorIntroduction,
} from '@/types/construction/ArmorType';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';

import {
  checkEquipmentIntroductionYears,
  unitTechSideFromIdentity,
  type IUnitTechSide,
} from './equipmentIntroduction';
import {
  readBlkUnitTechnology,
  UnitTechnologyDecodeError,
} from './unitTechnology';
import {
  INTRO_YEAR_MARGIN,
  isExplicitValidationYear,
  isIntroducedByValidationYear,
  omniIntroductionErrors,
  resolveValidationYears,
} from './validationYear';

export type PersonnelIntroductionFacts = {
  readonly originalBuildYear?: number;
  readonly isOmni?: boolean;
  readonly sourceArmorTech?: number;
};

type Unit = Pick<
  IBaseUnit,
  'metadata' | 'techBase' | 'sourceTechnology' | 'nativePersonnelConstruction'
> &
  PersonnelIntroductionFacts & {
    readonly equipment: readonly { readonly equipmentId: string }[];
  };

function readNativeOriginalBuildYear(
  native: IBlkDocument | undefined,
): number | undefined {
  if (!native) return undefined;
  const field = readBlkInteger(
    native.rawTags,
    'originalBuildYear',
    native.originalBuildYear,
  );
  return field.present ? field.value : undefined;
}

function readNativeArmorTechLevel(
  native: IBlkDocument | undefined,
): number | undefined {
  if (!native) return undefined;
  return readBlkArmorTechLevel(native.rawTags, native.armorTech).value;
}

function readIsOmni(unit: Unit): boolean {
  if (unit.isOmni !== undefined) return unit.isOmni;
  const native = unit.nativePersonnelConstruction;
  if (!native) return false;
  const raw = readBlkFieldLines(native.rawTags, 'omni')[0]?.toLowerCase();
  return raw === '1' || raw === 'true';
}

function resolveTechSide(unit: Unit): IUnitTechSide {
  if (unit.sourceTechnology !== undefined)
    return unitTechSideFromIdentity(unit.sourceTechnology);
  if (unit.nativePersonnelConstruction) {
    try {
      return unitTechSideFromIdentity(
        readBlkUnitTechnology(unit.nativePersonnelConstruction),
      );
    } catch (error) {
      if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    }
  }
  return {
    clan: /clan/i.test(unit.techBase),
    mixed: /mixed/i.test(unit.techBase),
  };
}

/**
 * Resolve the armor side (`TechConstants.isClan(getArmorTechLevel(1))`) per
 * `BLKFile.java:1950-1988`: explicit `armor_tech_level` / `armor_tech`,
 * falling back to chassis side when absent, then normalizing `TechBase.ALL`
 * armors to the chassis side on non-mixed units.
 */
function resolveArmorClanSide(
  unit: Unit,
  unitTech: IUnitTechSide,
  armorCode: number,
): boolean {
  const armorTechLevel =
    unit.sourceArmorTech ??
    readNativeArmorTechLevel(unit.nativePersonnelConstruction);
  let clanArmor =
    armorTechLevel !== undefined
      ? isClanTechLevel(armorTechLevel)
      : unitTech.clan;
  if (!unitTech.mixed) {
    const progression = getJavaArmorTechProgression(armorCode, clanArmor);
    if (progression?.techBase === 'ALL') {
      clanArmor = unitTech.clan;
    }
  }
  return clanArmor;
}

/** Preserve Java's diagnostic order and suppress an armor error already
 * reported for the same equipment. A missing year leaves this check inactive. */
export function checkPersonnelIntroduction(
  unit: Unit,
  armorCode: number,
  validationYear?: number,
):
  | { errors: string[]; years: readonly number[]; unitTech: IUnitTechSide }
  | undefined {
  const unitYear = unit.metadata?.year;
  if (!isExplicitValidationYear(validationYear) && !Number.isFinite(unitYear)) {
    return undefined;
  }
  const originalBuildYear =
    unit.originalBuildYear ??
    readNativeOriginalBuildYear(unit.nativePersonnelConstruction);
  const years = resolveValidationYears(
    unitYear,
    originalBuildYear,
    validationYear,
  );
  const unitTech = resolveTechSide(unit);

  const errors: string[] = [];

  // 1. Omni technology (TestEntity.java:1477-1486)
  if (readIsOmni(unit)) {
    errors.push(
      ...omniIntroductionErrors({
        isOmni: true,
        years,
        clan: unitTech.clan,
        mixed: unitTech.mixed,
        isTank: false,
        margin: INTRO_YEAR_MARGIN,
      }),
    );
  }

  // 2. Mounted equipment (TestEntity.java:1487-1512)
  const equipmentViolations = checkEquipmentIntroductionYears({
    equipment: unit.equipment.map((mount) => mount.equipmentId),
    years,
    clan: unitTech.clan,
    mixed: unitTech.mixed,
    margin: INTRO_YEAR_MARGIN,
  });
  for (const violation of equipmentViolations) {
    errors.push(violation.message);
  }

  // 3. Armor (TestEntity.java:1513-1554), deduplicated against checked equipment (:1535)
  const clanArmor = resolveArmorClanSide(unit, unitTech, armorCode);
  const armorIntro = javaArmorIntroduction(
    armorCode,
    clanArmor,
    unitTech.clan,
    unitTech.mixed,
  );
  if (
    armorIntro &&
    !isIntroducedByValidationYear(armorIntro.year, years, INTRO_YEAR_MARGIN) &&
    !equipmentViolations.some(
      (v) =>
        v.name === armorIntro.name && v.introductionYear === armorIntro.year,
    )
  ) {
    errors.push(
      `${armorIntro.name} armor has intro date of ${armorIntro.year}`,
    );
  }

  return { errors, years, unitTech };
}
