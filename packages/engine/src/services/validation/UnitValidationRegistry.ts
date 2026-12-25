/**
 * Unit Validation Registry
 *
 * Hierarchical registry for unit validation rules. Manages universal rules,
 * category rules, and unit-type-specific rules.
 */

import type { ValidationCategory } from '../../types/validation/rules/ValidationRuleInterfaces';

import { UnitType } from '../../types/unit/BattleMechInterfaces';
import {
  UnitCategory,
  type IUnitValidationRule,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRegistry,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
} from '../../types/validation/UnitValidationInterfaces';
import { getCategoryForUnitType } from '../../utils/validation/UnitCategoryMapper';
import {
  createSingleton,
  type SingletonFactory,
} from '../core/createSingleton';

/**
 * Default priority for rules without explicit priority
 */
const DEFAULT_PRIORITY = 100;

/**
 * Internal rule wrapper that implements IUnitValidationRule
 */
class UnitValidationRule implements IUnitValidationRule {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ValidationCategory;
  readonly priority: number;
  readonly applicableUnitTypes: readonly UnitType[] | 'ALL';

  private readonly validateFn: (
    context: IUnitValidationContext,
  ) => IUnitValidationRuleResult;
  private readonly canValidateFn?: (context: IUnitValidationContext) => boolean;

  constructor(definition: IUnitValidationRuleDefinition) {
    this.id = definition.id;
    this.name = definition.name;
    this.description = definition.description;
    this.category = definition.category;
    this.priority = definition.priority ?? DEFAULT_PRIORITY;
    this.applicableUnitTypes = definition.applicableUnitTypes ?? 'ALL';
    this.validateFn = definition.validate;
    this.canValidateFn = definition.canValidate;
  }

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    return this.validateFn(context);
  }

  canValidate(context: IUnitValidationContext): boolean {
    if (this.applicableUnitTypes !== 'ALL') {
      if (!this.applicableUnitTypes.includes(context.unitType)) {
        return false;
      }
    }

    if (this.canValidateFn) {
      return this.canValidateFn(context);
    }

    return true;
  }
}

/**
 * Unit Validation Registry implementation
 *
 * Manages rules at three levels:
 * 1. Universal rules (apply to ALL unit types)
 * 2. Category rules (apply to unit categories like MECH, VEHICLE)
 * 3. Unit-type rules (apply to specific unit types like BATTLEMECH)
 */
export class UnitValidationRegistry implements IUnitValidationRegistry {
  private universalRules: Map<string, IUnitValidationRule> = new Map();

  private categoryRules: Map<UnitCategory, Map<string, IUnitValidationRule>> =
    new Map();

  private unitTypeRules: Map<UnitType, Map<string, IUnitValidationRule>> =
    new Map();

  private allRulesById: Map<string, IUnitValidationRule> = new Map();

  private resolvedRulesCache: Map<UnitType, readonly IUnitValidationRule[]> =
    new Map();

  constructor() {
    for (const category of Object.values(UnitCategory)) {
      this.categoryRules.set(category, new Map());
    }

    for (const unitType of Object.values(UnitType)) {
      this.unitTypeRules.set(unitType, new Map());
    }
  }

  registerUniversalRule = (definition: IUnitValidationRuleDefinition): void => {
    const rule = new UnitValidationRule({
      ...definition,
      applicableUnitTypes: 'ALL',
    });

    this.universalRules.set(rule.id, rule);
    this.allRulesById.set(rule.id, rule);
    this.clearCache();
  };

  registerCategoryRule = (
    category: UnitCategory,
    definition: IUnitValidationRuleDefinition,
  ): void => {
    const rule = new UnitValidationRule(definition);

    const categoryMap = this.categoryRules.get(category);
    if (categoryMap) {
      categoryMap.set(rule.id, rule);
    }
    this.allRulesById.set(rule.id, rule);
    this.clearCache();
  };

  registerUnitTypeRule = (
    unitType: UnitType,
    definition: IUnitValidationRuleDefinition,
  ): void => {
    const rule = new UnitValidationRule({
      ...definition,
      applicableUnitTypes: [unitType],
    });

    const unitTypeMap = this.unitTypeRules.get(unitType);
    if (unitTypeMap) {
      unitTypeMap.set(rule.id, rule);
    }
    this.allRulesById.set(rule.id, rule);
    this.clearCache();
  };

  unregister = (ruleId: string): void => {
    this.universalRules.delete(ruleId);

    Array.from(this.categoryRules.values()).forEach((categoryMap) => {
      categoryMap.delete(ruleId);
    });

    Array.from(this.unitTypeRules.values()).forEach((unitTypeMap) => {
      unitTypeMap.delete(ruleId);
    });

    this.allRulesById.delete(ruleId);
    this.clearCache();
  };

  /**
   * Get all rules applicable to a unit type: universal, then category, then
   * unit-type rules. Within a level, lower priority runs first and equal
   * priorities keep registration order.
   */
  getRulesForUnitType = (
    unitType: UnitType,
  ): readonly IUnitValidationRule[] => {
    const cached = this.resolvedRulesCache.get(unitType);
    if (cached) {
      return cached;
    }

    const category = getCategoryForUnitType(unitType);
    const levels = [
      this.universalRules,
      category && this.categoryRules.get(category),
      this.unitTypeRules.get(unitType),
    ];
    const rules = levels.flatMap((level) =>
      Array.from(level?.values() ?? []).sort((a, b) => a.priority - b.priority),
    );

    this.resolvedRulesCache.set(unitType, rules);
    return rules;
  };

  getRule = (ruleId: string): IUnitValidationRule | undefined => {
    return this.allRulesById.get(ruleId);
  };

  getUniversalRules = (): readonly IUnitValidationRule[] => {
    return Array.from(this.universalRules.values());
  };

  getCategoryRules = (
    category: UnitCategory,
  ): readonly IUnitValidationRule[] => {
    const categoryMap = this.categoryRules.get(category);
    return categoryMap ? Array.from(categoryMap.values()) : [];
  };

  getUnitTypeRules = (unitType: UnitType): readonly IUnitValidationRule[] => {
    const unitTypeMap = this.unitTypeRules.get(unitType);
    return unitTypeMap ? Array.from(unitTypeMap.values()) : [];
  };

  clear = (): void => {
    this.universalRules.clear();
    Array.from(this.categoryRules.values()).forEach((categoryMap) => {
      categoryMap.clear();
    });
    Array.from(this.unitTypeRules.values()).forEach((unitTypeMap) => {
      unitTypeMap.clear();
    });
    this.allRulesById.clear();
    this.clearCache();
  };

  clearCache = (): void => {
    this.resolvedRulesCache.clear();
  };
}

const unitValidationRegistryFactory: SingletonFactory<UnitValidationRegistry> =
  createSingleton((): UnitValidationRegistry => new UnitValidationRegistry());

export function getUnitValidationRegistry(): UnitValidationRegistry {
  return unitValidationRegistryFactory.get();
}

/**
 * Reset the singleton registry (for testing)
 */
export function resetUnitValidationRegistry(): void {
  unitValidationRegistryFactory.reset();
}
