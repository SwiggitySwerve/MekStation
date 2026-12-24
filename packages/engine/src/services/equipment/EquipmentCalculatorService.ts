/**
 * Equipment Calculator Service
 *
 * Calculates variable equipment properties using the formula registry.
 * Supports both built-in and custom equipment formulas.
 */

import type { IVariableFormulas } from '@/types/equipment/VariableEquipment';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { entryAt } from '@/utils/indexed';

import type {
  IVariableEquipmentContext,
  ICalculatedEquipmentProperties,
} from '../core/types';

import { ValidationError } from '../core/errors';
import {
  formulaEvaluator,
  type IFormulaEvaluator,
  type FormulaContext,
} from './FormulaEvaluator';
import { formulaRegistry, type IFormulaRegistry } from './FormulaRegistry';
import { VARIABLE_EQUIPMENT_FORMULAS } from './variableEquipmentFormulas';

/**
 * The formulas for the equipment's own technology. Without an override for it
 * the base formulas apply.
 */
function formulasForTech(
  registered: IVariableFormulas,
  techBase: IVariableEquipmentContext['techBase'],
): IVariableFormulas {
  const override =
    techBase === undefined
      ? undefined
      : registered.techBaseOverrides?.[techBase];
  return override ? { ...registered, ...override } : registered;
}

/**
 * The C-bill price of built-in variable equipment, ignoring custom formulas.
 * The weight is worked out only when the price uses it, so a price needs no
 * field that only sizing reads. Throws when a field the price needs is absent.
 */
export function standardEquipmentCost(
  equipmentId: keyof typeof VARIABLE_EQUIPMENT_FORMULAS,
  context: FormulaContext,
  techBase?: IVariableEquipmentContext['techBase'],
): number {
  const formulas = formulasForTech(
    entryAt(VARIABLE_EQUIPMENT_FORMULAS, equipmentId),
    techBase,
  );
  const usesWeight = formulaEvaluator
    .getRequiredFields(formulas.cost)
    .includes('weight');
  return formulaEvaluator.evaluate(
    formulas.cost,
    usesWeight
      ? {
          ...context,
          weight: formulaEvaluator.evaluate(formulas.weight, context),
        }
      : context,
  );
}

/**
 * Equipment calculator service interface
 */
export interface IEquipmentCalculatorService {
  initialize(): Promise<void>;

  calculateProperties(
    equipmentId: string,
    context: IVariableEquipmentContext,
  ): ICalculatedEquipmentProperties;

  isVariable(equipmentId: string): boolean;

  getRequiredContext(equipmentId: string): readonly string[];

  getAllVariableEquipmentIds(): string[];
}

/**
 * Equipment Calculator Service implementation
 *
 * Uses FormulaRegistry for formula definitions and FormulaEvaluator for evaluation.
 */
export class EquipmentCalculatorService implements IEquipmentCalculatorService {
  private readonly registry: IFormulaRegistry;
  private readonly evaluator: IFormulaEvaluator;

  constructor(
    registry: IFormulaRegistry = formulaRegistry,
    evaluator: IFormulaEvaluator = formulaEvaluator,
  ) {
    this.registry = registry;
    this.evaluator = evaluator;
  }

  /**
   * Initialize the service (loads custom formulas from storage)
   */
  initialize = async (): Promise<void> => {
    await this.registry.initialize();
  };

  /**
   * Calculate properties for variable equipment
   */
  calculateProperties = (
    equipmentId: string,
    context: IVariableEquipmentContext,
  ): ICalculatedEquipmentProperties => {
    // Get formulas from registry
    const registered = this.registry.getFormulas(equipmentId);

    if (!registered) {
      throw new ValidationError(`Unknown variable equipment: ${equipmentId}`, [
        `Equipment ID '${equipmentId}' has no formula definition`,
      ]);
    }
    const formulas = formulasForTech(registered, context.techBase);

    // Validate required context
    const formulaContext = this.buildFormulaContext(context);
    const required = formulas.requiredContext;
    const missing = required.filter(
      (field) => formulaContext[field] === undefined,
    );

    if (missing.length > 0) {
      throw new ValidationError(
        `Missing required context for ${equipmentId}`,
        missing.map((f) => `Missing: ${f}`),
      );
    }

    // Calculate weight first (may be needed by other formulas)
    const weight = this.evaluator.evaluate(formulas.weight, formulaContext);

    // Add calculated weight to context for EQUALS_WEIGHT formulas
    const contextWithWeight: FormulaContext = {
      ...formulaContext,
      weight,
    };

    // Calculate slots and cost
    const criticalSlots = this.evaluator.evaluate(
      formulas.criticalSlots,
      contextWithWeight,
    );
    // Sizing callers need not know what only the price uses, such as the
    // engine rating of MASC; the price is then left out.
    const priceable =
      this.evaluator.validateContext(formulas.cost, contextWithWeight)
        .length === 0;
    const costCBills = priceable
      ? this.evaluator.evaluate(formulas.cost, contextWithWeight)
      : undefined;

    // Calculate damage if formula exists (physical weapons)
    const damage = formulas.damage
      ? this.evaluator.evaluate(formulas.damage, contextWithWeight)
      : undefined;

    return {
      weight,
      criticalSlots,
      ...(costCBills !== undefined && { costCBills }),
      ...(damage !== undefined && { damage }),
    };
  };

  /**
   * Check if equipment has variable properties
   */
  isVariable = (equipmentId: string): boolean => {
    return this.registry.isVariable(equipmentId);
  };

  /**
   * Get required context fields for equipment
   */
  getRequiredContext = (equipmentId: string): readonly string[] => {
    return this.registry.getRequiredContext(equipmentId);
  };

  /**
   * Get all variable equipment IDs
   */
  getAllVariableEquipmentIds = (): string[] => {
    return this.registry.getAllVariableEquipmentIds();
  };

  // ============================================================================
  // HELPERS
  // ============================================================================

  /**
   * Build formula context from variable equipment context
   */
  private buildFormulaContext(
    context: IVariableEquipmentContext,
  ): FormulaContext {
    const formulaContext: FormulaContext = { isQuad: context.isQuad ? 1 : 0 };

    // Map all defined properties to formula context
    if (context.tonnage !== undefined) {
      formulaContext.tonnage = context.tonnage;
    }
    if (context.engineRating !== undefined) {
      formulaContext.engineRating = context.engineRating;
    }
    if (context.engineWeight !== undefined) {
      formulaContext.engineWeight = context.engineWeight;
    }
    if (context.directFireWeaponTonnage !== undefined) {
      formulaContext.directFireWeaponTonnage = context.directFireWeaponTonnage;
    }
    if (context.techBase !== undefined) {
      // Convert TechBase enum to string for formula context
      formulaContext.techBase =
        typeof context.techBase === 'string'
          ? 0 // Default numeric value
          : context.techBase;
    }

    return formulaContext;
  }
}

// Singleton instance with lazy initialization
const equipmentCalculatorServiceFactory: SingletonFactory<EquipmentCalculatorService> =
  createSingleton(
    (): EquipmentCalculatorService => new EquipmentCalculatorService(),
  );

export function getEquipmentCalculatorService(): EquipmentCalculatorService {
  return equipmentCalculatorServiceFactory.get();
}

/**
 * Variable equipment ID constants
 * Preserved for backwards compatibility
 */
export const VARIABLE_EQUIPMENT = {
  // Movement equipment
  TARGETING_COMPUTER_IS: 'targeting-computer-is',
  TARGETING_COMPUTER_CLAN: 'targeting-computer-clan',
  MASC_IS: 'masc-is',
  MASC_CLAN: 'masc-clan',
  SUPERCHARGER: 'supercharger',
  PARTIAL_WING: 'partial-wing',
  TSM: 'tsm',

  // Physical weapons
  HATCHET: 'hatchet',
  SWORD: 'sword',
  MACE: 'mace',
  CLAWS: 'claws',
  LANCE: 'lance',
  TALONS: 'talons',
  RETRACTABLE_BLADE: 'retractable-blade',
  FLAIL: 'flail',
  WRECKING_BALL: 'wrecking-ball',
} as const;
