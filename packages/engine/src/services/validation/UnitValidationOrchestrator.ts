/**
 * Unit Validation Orchestrator
 *
 * Executes validation rules against units with support for
 * filtering by category, unit type, and options.
 */

import {
  UnitCategory,
  type IValidatableUnit,
  type IUnitValidationContext,
  type IUnitValidationOptions,
  type IUnitValidationResult,
  type IUnitValidationRuleResult,
  type IUnitValidationOrchestrator,
  type IUnitValidationRegistry,
  UnitValidationSeverity,
} from '../../types/validation/UnitValidationInterfaces';
import { getCategoryForUnitType } from '../../utils/validation/UnitCategoryMapper';
import {
  createSingleton,
  type SingletonFactory,
} from '../core/createSingleton';
import { getUnitValidationRegistry } from './UnitValidationRegistry';

const DEFAULT_OPTIONS: IUnitValidationOptions = {
  maxErrors: 100,
};

/**
 * Unit Validation Orchestrator implementation
 *
 * Orchestrates validation rule execution for units, handling:
 * - Rule selection based on unit type
 * - Priority-based execution order
 * - Result aggregation
 * - Options like maxErrors, skipRules
 */
export class UnitValidationOrchestrator implements IUnitValidationOrchestrator {
  private registry: IUnitValidationRegistry;

  constructor(registry?: IUnitValidationRegistry) {
    this.registry = registry ?? getUnitValidationRegistry();
  }

  validate = (
    unit: IValidatableUnit,
    options?: IUnitValidationOptions,
  ): IUnitValidationResult => {
    const startTime = performance.now();
    const mergedOptions = { ...DEFAULT_OPTIONS, ...options };

    const context = this.buildContext(unit, mergedOptions);

    let rules = this.registry.getRulesForUnitType(unit.unitType);

    if (mergedOptions.skipRules && mergedOptions.skipRules.length > 0) {
      const skipSet = new Set(mergedOptions.skipRules);
      rules = rules.filter((rule) => !skipSet.has(rule.id));
    }

    if (mergedOptions.categories && mergedOptions.categories.length > 0) {
      const categorySet = new Set(mergedOptions.categories);
      rules = rules.filter((rule) => categorySet.has(rule.category));
    }

    const results = this.executeRules(rules, context, mergedOptions);

    return this.buildResult(results, context, startTime);
  };

  private buildContext(
    unit: IValidatableUnit,
    options: IUnitValidationOptions,
  ): IUnitValidationContext {
    const unitCategory =
      getCategoryForUnitType(unit.unitType) ?? UnitCategory.MECH;

    return {
      unit,
      unitType: unit.unitType,
      unitCategory,
      techBase: unit.techBase,
      campaignYear: options.campaignYear,
      validationYear: options.validationYear,
      rulesLevelFilter: options.rulesLevelFilter,
      options,
      cache: new Map(),
    };
  }

  private executeRules(
    rules: readonly ReturnType<
      IUnitValidationRegistry['getRulesForUnitType']
    >[number][],
    context: IUnitValidationContext,
    options: IUnitValidationOptions,
  ): IUnitValidationRuleResult[] {
    const results: IUnitValidationRuleResult[] = [];
    let errorCount = 0;
    const maxErrors = options.maxErrors ?? 100;

    for (const rule of rules) {
      if (errorCount >= maxErrors) {
        break;
      }

      if (!rule.canValidate(context)) {
        continue;
      }

      const result = this.executeRule(rule, context);
      results.push(result);

      errorCount += result.errors.filter(
        (e) =>
          e.severity === UnitValidationSeverity.CRITICAL_ERROR ||
          e.severity === UnitValidationSeverity.ERROR,
      ).length;
    }

    return results;
  }

  private executeRule(
    rule: ReturnType<IUnitValidationRegistry['getRule']> & object,
    context: IUnitValidationContext,
  ): IUnitValidationRuleResult {
    const startTime = performance.now();

    try {
      const result = rule.validate(context);
      const executionTime = performance.now() - startTime;

      return {
        ...result,
        executionTime,
      };
    } catch (error) {
      const executionTime = performance.now() - startTime;

      return {
        ruleId: rule.id,
        ruleName: rule.name,
        passed: false,
        errors: [
          {
            ruleId: rule.id,
            ruleName: rule.name,
            severity: UnitValidationSeverity.ERROR,
            category: rule.category,
            message: `Rule execution failed: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        warnings: [],
        infos: [],
        executionTime,
      };
    }
  }

  private buildResult(
    results: IUnitValidationRuleResult[],
    context: IUnitValidationContext,
    startTime: number,
  ): IUnitValidationResult {
    let criticalErrorCount = 0;
    let errorCount = 0;
    let warningCount = 0;
    let infoCount = 0;
    let hasCriticalErrors = false;

    for (const result of results) {
      for (const error of result.errors) {
        if (error.severity === UnitValidationSeverity.CRITICAL_ERROR) {
          criticalErrorCount++;
          hasCriticalErrors = true;
        } else {
          errorCount++;
        }
      }
      warningCount += result.warnings.length;
      infoCount += result.infos.length;
    }

    const totalExecutionTime = performance.now() - startTime;
    const maxErrors = context.options.maxErrors ?? 100;
    const totalErrors = criticalErrorCount + errorCount;

    return {
      isValid: criticalErrorCount === 0 && errorCount === 0,
      hasCriticalErrors,
      results,
      criticalErrorCount,
      errorCount,
      warningCount,
      infoCount,
      totalExecutionTime,
      validatedAt: new Date().toISOString(),
      unitType: context.unitType,
      unitCategory: context.unitCategory,
      truncated: totalErrors >= maxErrors,
    };
  }
}

const unitValidationOrchestratorFactory: SingletonFactory<UnitValidationOrchestrator> =
  createSingleton(
    (): UnitValidationOrchestrator => new UnitValidationOrchestrator(),
  );

export function getUnitValidationOrchestrator(): UnitValidationOrchestrator {
  return unitValidationOrchestratorFactory.get();
}

/**
 * Reset the singleton orchestrator (for testing)
 */
export function resetUnitValidationOrchestrator(): void {
  unitValidationOrchestratorFactory.reset();
}

export function validateUnit(
  unit: IValidatableUnit,
  options?: IUnitValidationOptions,
): IUnitValidationResult {
  return getUnitValidationOrchestrator().validate(unit, options);
}
