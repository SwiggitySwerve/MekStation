/**
 * Limits on LandAirMeks, leg gear, superheavy 'Mechs and center torso room.
 * Every rule passes a fact it does not have.
 */
import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import {
  LOCATION_SLOT_COUNTS,
  MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import {
  getInternalStructureDefinition,
  type InternalStructureType,
} from '@/types/construction/InternalStructureType';
import { configurationRegistry } from '@/types/construction/mechConfigRegistry';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { LARGE_ENGINE_ABOVE_RATING } from '@/utils/construction/engineCalculations';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

const MECH_TYPES = [UnitType.BATTLEMECH, UnitType.OMNIMECH];

/** TestMek.java:1312-1317: a LAM takes standard or compact fusion only. */
const LAM_ENGINES: ReadonlySet<string> = new Set([
  EngineType.STANDARD,
  EngineType.COMPACT,
]);

/**
 * VAL-BM-014: LandAirMek limits (TestMek.java:1270-1300,1312-1317).
 * Landing gear and avionics are not checked: MegaMek installs them itself
 * (LandAirMek.java:202-245) and its verifier never asks for them.
 */
export const BattleMechLAMLimits: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-014',
  name: 'LandAirMech Limits',
  description:
    'A LandAirMech is at most 55 tons, with a standard or compact fusion engine and structure and armor that use no critical slots',
  category: ValidationCategory.CONSTRUCTION,
  priority: 23,
  applicableUnitTypes: MECH_TYPES,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    const configuration = unit.mechFrame?.configuration;
    if (configuration !== MechConfiguration.LAM) {
      return createRuleResult(this, { errors });
    }
    const refuse = (field: string, message: string): void =>
      addRuleDiagnostic(errors, this, UnitValidationSeverity.ERROR, message, {
        field,
      });

    const maxTonnage = configurationRegistry.getMaxTonnage(configuration);
    if (maxTonnage !== undefined && unit.weight > maxTonnage) {
      refuse(
        'weight',
        `A LandAirMech cannot be heavier than ${maxTonnage} tons.`,
      );
    }
    if (unit.engineType && !LAM_ENGINES.has(unit.engineType)) {
      refuse(
        'engineType',
        `A LandAirMech takes a standard or compact fusion engine only, not ${unit.engineType}.`,
      );
    }
    const structure = getInternalStructureDefinition(
      unit.internalStructureType as InternalStructureType,
    );
    if (structure && structure.criticalSlots > 0) {
      refuse(
        'internalStructureType',
        `A LandAirMech cannot use ${structure.type} structure.`,
      );
    }
    const armor = getArmorDefinition(unit.armorType as ArmorTypeEnum);
    if (
      armor &&
      (armor.type === ArmorTypeEnum.HARDENED || armor.criticalSlots > 0)
    ) {
      refuse('armorType', `A LandAirMech cannot use ${armor.type} armor.`);
    }
    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-015: tracks and talons go in every leg of any 'Mech, one cell of
 * tracks and two of talons (one on a superheavy), TestMek.java:1004-1034.
 * A QuadVee with no tracks at all passes, as it does there.
 */
export const BattleMechLegGear: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-015',
  name: 'Tracks and Talons in Every Leg',
  description: 'Tracks and talons must be installed in every leg',
  category: ValidationCategory.CONSTRUCTION,
  priority: 24,
  applicableUnitTypes: MECH_TYPES,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    const legs = unit.mechFrame?.legs ?? [];
    const gear = [
      { name: 'Tracks', key: 'tracks' as const, cells: 1 },
      {
        name: 'Talons',
        key: 'talons' as const,
        cells: isSuperHeavy(unit.weight) ? 1 : 2,
      },
    ];
    for (const { name, key, cells } of gear) {
      if (
        legs.some((leg) => leg[key] > 0) &&
        legs.some((leg) => leg[key] !== cells)
      ) {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.ERROR,
          `${name} need ${cells} critical ${cells === 1 ? 'slot' : 'slots'} in each leg.`,
          { field: 'equipment' },
        );
      }
    }
    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-016: a 'Mech over 100 tons takes the superheavy gyro and a lighter
 * one may not (TestMek.java:1156-1173). The verifier does not ask for a
 * superheavy cockpit, so neither does this.
 */
export const BattleMechSuperheavyGyro: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-016',
  name: 'Superheavy Gyro',
  description:
    'Only a superheavy BattleMech takes, and needs, a superheavy gyro',
  category: ValidationCategory.CONSTRUCTION,
  priority: 25,
  applicableUnitTypes: MECH_TYPES,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    if (
      unit.gyroType &&
      isSuperHeavy(unit.weight) !== (unit.gyroType === GyroType.SUPERHEAVY)
    ) {
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.ERROR,
        isSuperHeavy(unit.weight)
          ? "A 'Mech over 100 tons needs a superheavy gyro."
          : "Only a 'Mech over 100 tons can use a superheavy gyro.",
        { field: 'gyroType' },
      );
    }
    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-017: engine, gyro and cockpit fit the center torso (MegaMekLab
 * 62bf1936 BMStructureTab.java:612-683,1203-1241 hasCTSpace; superheavies are
 * exempt there), and a compact engine is never large (MegaMek 48fcb2f64
 * Engine.java:297, invalidCompactLarge).
 */
export const BattleMechCenterTorsoRoom: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-017',
  name: 'Center Torso Room',
  description:
    'Engine, gyro and cockpit must fit the center torso, and a compact engine stops at rating 400',
  category: ValidationCategory.CONSTRUCTION,
  priority: 26,
  applicableUnitTypes: MECH_TYPES,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    const engineType = unit.engineType as EngineType | undefined;
    const rating = unit.engineRating;
    if (!engineType || rating === undefined || !unit.gyroType) {
      return createRuleResult(this, { errors });
    }
    const refuse = (field: string, message: string): void =>
      addRuleDiagnostic(errors, this, UnitValidationSeverity.ERROR, message, {
        field,
      });

    if (
      engineType === EngineType.COMPACT &&
      rating > LARGE_ENGINE_ABOVE_RATING
    ) {
      refuse(
        'engineType',
        `A compact engine cannot be rated above ${LARGE_ENGINE_ABOVE_RATING}.`,
      );
    }
    const needed = getFixedSlotNames(
      MechLocation.CENTER_TORSO,
      engineType,
      rating,
      unit.gyroType as GyroType,
      undefined,
      unit.cockpitType,
    ).size;
    const room = LOCATION_SLOT_COUNTS[MechLocation.CENTER_TORSO];
    if (!isSuperHeavy(unit.weight) && needed > room) {
      refuse(
        'engineRating',
        `The engine, gyro and cockpit need ${needed} center torso slots, but there are ${room}.`,
      );
    }
    return createRuleResult(this, { errors });
  },
};
