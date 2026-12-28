import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
import type { BattleMechArmorValidationContext } from '@/utils/validation/mechValidationProjection.types';

import {
  ARMOR_DEFINITIONS,
  javaArmorIntroduction,
} from '@/types/construction/ArmorType';
import {
  COCKPIT_DEFINITIONS,
  getCockpitIntroductionYear,
} from '@/types/construction/CockpitType';
import {
  ENGINE_DEFINITIONS,
  getMechEngineIntroductionYear,
} from '@/types/construction/EngineType';
import { GYRO_DEFINITIONS } from '@/types/construction/GyroType';
import { INTERNAL_STRUCTURE_DEFINITIONS } from '@/types/construction/InternalStructureType';
import { getEnhancementPrototypeYear } from '@/types/construction/MovementEnhancement';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IValidatableUnit,
  type IUnitValidationError,
  type IUnitValidationResult,
  type IUnitValidationRuleDefinition,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { loadEquipmentCatalog } from '@/utils/construction/equipmentBV/catalogLoader';
import {
  classifyEquipmentTechBase,
  isRetrofittableIntroExemptEquipment,
  resolveEquipmentIntroYear,
  type IUnitTechSide,
} from '@/utils/construction/equipmentIntroduction';
import {
  getOmniIntroductionYear,
  INTRO_YEAR_MARGIN,
  isIntroducedByValidationYear,
  resolveValidationYears,
  selectEffectiveValidationYear,
} from '@/utils/construction/validationYear';

import { createRuleError, createRuleResult } from '../ruleResults';

/**
 * EquipmentConverters collapses raw JSON `techBase: "BOTH"` to
 * `TechBase.INNER_SPHERE` (`parseTechBase`, `TechBase.ts:45-58`). Restore the
 * raw `BOTH` classification so Clan single-tech BattleMechs still check shared
 * items (`TestEntity.java:1500-1503`; `TechAdvancement.java:691-698`).
 */
function resolveCatalogEquipmentTechBase(
  equipment: Pick<IEquipmentItem, 'id' | 'techBase'>,
  rawCatalog: ReadonlyMap<string, { readonly techBase: string }>,
): string {
  if (classifyEquipmentTechBase(equipment.techBase) === 'BOTH') {
    return 'BOTH';
  }
  if (equipment.techBase === TechBase.INNER_SPHERE) {
    const rawEntry = rawCatalog.get(equipment.id.toLowerCase());
    if (rawEntry && classifyEquipmentTechBase(rawEntry.techBase) === 'BOTH') {
      return 'BOTH';
    }
  }
  return equipment.techBase;
}

/** One live date accessor; catalog date corrections need no validator changes. */
function getMechComponentIntroductionDates(
  unit: IValidatableUnit,
): readonly { name: string; introductionYear?: number }[] {
  const mixed = unit.techBaseMode === TechBaseMode.MIXED;
  const clan = unit.techBase === TechBase.CLAN;
  const unitTech: IUnitTechSide = { clan, mixed };
  const components: { name: string; introductionYear?: number }[] = [];

  // Omni technology: MegaMek 48fcb2f64 TestEntity.java:1477-1486; Entity.java:1774-1818,1876-1882.
  if (unit.isOmni === true || unit.unitType === UnitType.OMNIMECH) {
    components.push({
      name: 'Omni technology',
      introductionYear: getOmniIntroductionYear(unitTech),
    });
  }

  const catalog = new Map((unit.equipmentCatalog ?? []).map((e) => [e.id, e]));
  const rawCatalog = loadEquipmentCatalog();
  for (const id of new Set(
    (unit.mountedEquipment ?? []).map((e) => e.equipmentId),
  )) {
    // Retrofittable EI/DNI cockpit modifications: TestEntity.java:1493-1498.
    if (isRetrofittableIntroExemptEquipment(id)) continue;
    const equipment = catalog.get(id);
    if (!equipment || equipment.category === EquipmentCategory.AMMUNITION)
      continue;
    if (isRetrofittableIntroExemptEquipment(id, equipment)) continue;

    // A single-tech unit evaluates its own side + BOTH; mixed evaluates all (:1500-1503).
    const effectiveTechBase = resolveCatalogEquipmentTechBase(
      equipment,
      rawCatalog,
    );
    const resolvedIntro = resolveEquipmentIntroYear(
      {
        id: equipment.id,
        name: equipment.name,
        techBase: effectiveTechBase,
        category: equipment.category,
        introductionYear: equipment.introductionYear,
        clanIntroductionYear: rawCatalog.get(equipment.id)
          ?.clanIntroductionYear,
      },
      unitTech,
    );
    if (resolvedIntro === undefined) continue;

    components.push({
      name: equipment.name,
      introductionYear:
        getEnhancementPrototypeYear(equipment.id, equipment.techBase) ??
        resolvedIntro,
    });
  }

  const cockpit = COCKPIT_DEFINITIONS.find((e) => e.type === unit.cockpitType);
  if (cockpit)
    components.push({
      name: cockpit.name,
      introductionYear: getCockpitIntroductionYear(
        cockpit.type,
        unit.techBase,
        mixed,
      ),
    });
  for (const definition of [
    INTERNAL_STRUCTURE_DEFINITIONS.find(
      (e) => e.type === unit.internalStructureType,
    ),
    ARMOR_DEFINITIONS.find((e) => e.type === unit.armorType),
    GYRO_DEFINITIONS.find((e) => e.type === unit.gyroType),
  ]) {
    if (definition) components.push(definition);
  }
  // Armor that differs by location: each type on its own side or else the
  // unit's (TestEntity.java:1526-1557; MtfFile.java:483-525). The two sides of
  // a type share a name, so the name is reported once, with the later year.
  const { patchworkArmor } = unit as IValidatableUnit &
    BattleMechArmorValidationContext;
  const locationArmors = new Map<string, number>();
  for (const [location, code] of Object.entries(
    patchworkArmor?.typeByLocation ?? {},
  )) {
    const side = patchworkArmor?.techBaseByLocation?.[location];
    const armor = javaArmorIntroduction(
      code,
      side ? side === 'CLAN' : clan,
      clan,
      mixed,
    );
    if (!armor) continue;
    const latest = Math.max(armor.year, locationArmors.get(armor.name) ?? 0);
    locationArmors.set(armor.name, latest);
  }
  for (const [name, introductionYear] of Array.from(locationArmors)) {
    components.push({ name, introductionYear });
  }
  const engine = ENGINE_DEFINITIONS.find((e) => e.type === unit.engineType);
  if (engine) {
    const rating = unit.engineRating ?? 0;
    components.push({
      name: rating > 0 ? `${engine.name} ${rating}` : engine.name,
      introductionYear: getMechEngineIntroductionYear(
        engine.type,
        rating,
        clan,
        mixed,
      ),
    });
  }
  return components;
}

/**
 * What MegaMek refuses the design for: every error, and this rule's year
 * warnings (TestMek.java:769-771). The editor saves a design that has only the
 * warnings; the comparisons with MegaMek count them.
 */
export function megaMekRefusals(
  result: IUnitValidationResult,
): readonly IUnitValidationError[] {
  return result.results.flatMap((rule) =>
    rule.ruleId === BattleMechIntroductionYear.id
      ? [...rule.errors, ...rule.warnings]
      : rule.errors,
  );
}

// MegaMek 48fcb2f64 TestEntity.java:1471-1622. The verifier's margin is
// separate from the effective introduction dates owned by each definition.
// MegaMek refuses the design; here a year only warns, so that it can be saved.
export const BattleMechIntroductionYear: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-011',
  name: 'Component Introduction Years',
  description:
    'Mech components must be introduced within five years of the validation year',
  category: ValidationCategory.ERA,
  priority: 20,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],
  validate(context) {
    const { unit } = context;
    const limits = context.options?.campaignPartLimits;
    if (limits) {
      return createRuleResult(this, {
        errors: limits.map((limit) =>
          createRuleError(
            { ...this, name: 'Campaign Part Limits' },
            UnitValidationSeverity.ERROR,
            limit,
          ),
        ),
      });
    }
    const effectiveValidationYear = selectEffectiveValidationYear({
      validationYear:
        context.validationYear !== undefined
          ? context.validationYear
          : context.options?.validationYear,
      campaignYear:
        context.campaignYear !== undefined
          ? context.campaignYear
          : context.options?.campaignYear,
    });
    const validationYears = resolveValidationYears(
      unit.introductionYear,
      unit.originalBuildYear,
      effectiveValidationYear,
    );
    const latestYear = Math.max(...validationYears);
    const compared =
      effectiveValidationYear === undefined
        ? 'this design is from'
        : 'the check is for';
    const warnings = getMechComponentIntroductionDates(unit)
      .filter(
        (e): e is { name: string; introductionYear: number } =>
          e.introductionYear !== undefined &&
          !isIntroducedByValidationYear(
            e.introductionYear,
            validationYears,
            INTRO_YEAR_MARGIN,
          ),
      )
      .map((e) =>
        createRuleError(
          this,
          UnitValidationSeverity.WARNING,
          `${e.name} exists from ${e.introductionYear}, ${compared} ${latestYear}`,
          {
            field: 'introductionYear',
            expected: `<= ${latestYear + INTRO_YEAR_MARGIN}`,
            actual: String(e.introductionYear),
          },
        ),
      );
    return createRuleResult(this, { warnings });
  },
};
