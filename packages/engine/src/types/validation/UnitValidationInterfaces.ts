/**
 * Unit Validation Framework Interfaces
 *
 * Defines the hierarchical validation framework for all MekStation unit types.
 * Provides universal validation rules applicable to every unit, category-specific
 * rules for related unit groups, and unit-type-specific rules.
 */

import type { MechLocation } from '../construction/CriticalSlotAllocation';
import type { MechConfiguration } from '../construction/MechConfigurationSystem';
import type { TechBaseMode } from '../construction/TechBaseConfiguration';
import type { TechBase, RulesLevel, Era } from '../enums';
import type { IEquipmentItem } from '../equipment/EquipmentItem';
import type { IMountedEquipmentInstance } from '../equipment/MountedEquipment';
import type { UnitType } from '../unit/BattleMechInterfaces';
import type {
  ValidationCategory,
  IValidationOptions,
} from './rules/ValidationRuleInterfaces';

/**
 * Unit category grouping related unit types
 */
export enum UnitCategory {
  /** BattleMech, OmniMech, IndustrialMech, ProtoMech */
  MECH = 'Mech',
  /** Vehicle, VTOL, SupportVehicle */
  VEHICLE = 'Vehicle',
  /** Aerospace, ConventionalFighter, SmallCraft, DropShip, JumpShip, WarShip, SpaceStation */
  AEROSPACE = 'Aerospace',
  /** Infantry, BattleArmor */
  PERSONNEL = 'Personnel',
}

/**
 * Extended validation severity with CRITICAL_ERROR for build-breaking issues
 */
export enum UnitValidationSeverity {
  /** Build-breaking issue - prevents save/export */
  CRITICAL_ERROR = 'Critical Error',
  /** Invalid configuration that violates construction rules */
  ERROR = 'Error',
  /** Legal but unusual configuration */
  WARNING = 'Warning',
  /** Informational message */
  INFO = 'Info',
}

/**
 * Base unit interface for validation
 * Represents the minimal fields all units must have for validation
 */
export interface IValidatableUnit {
  readonly id: string;
  readonly name: string;
  readonly unitType: UnitType;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  readonly introductionYear: number;
  /** Positive original build year for rebuilt/retrofitted designs (MegaMek 48fcb2f64 Entity.java:351,17917-17926; MtfFile.java:335-341). */
  readonly originalBuildYear?: number;
  readonly era: Era;
  readonly extinctionYear?: number;
  readonly weight: number;
  readonly cost: number;
  readonly battleValue: number;

  // Mech-specific optional fields
  /** Whether the unit uses Omni technology (TestEntity.java:1477-1486; Entity.java:1774-1818). */
  readonly isOmni?: boolean;
  readonly engineType?: string;
  readonly engineRating?: number;
  readonly gyroType?: string;
  readonly cockpitType?: string;
  readonly internalStructureType?: string;
  readonly armorType?: string;
  readonly techBaseMode?: TechBaseMode;
  readonly heatSinkCount?: number;
  readonly heatSinkType?: string;
  readonly totalArmorPoints?: number;
  readonly maxArmorPoints?: number;

  // Per-location armor allocation for detailed validation
  readonly armorByLocation?: IArmorByLocation;

  // Weight validation fields
  /** Total weight used by all components and equipment */
  readonly allocatedWeight?: number;
  /** Maximum weight allowed (same as weight/tonnage) */
  readonly maxWeight?: number;

  // Critical slot validation fields
  /** Per-location critical slot usage */
  readonly slotsByLocation?: ISlotsByLocation;
  readonly equipmentSlotIssues?: readonly ICriticalSlotIssue[];
  /** Carried items include unallocated bins; placement is validated separately. */
  readonly mountedEquipment?: readonly Pick<
    IMountedEquipmentInstance,
    'equipmentId' | 'weight'
  >[];
  readonly equipmentCatalog?: readonly IEquipmentItem[];
  /**
   * Source equipment names that failed loader identity resolution, prior to
   * verifier profile ignore filtering (MegaMek 48fcb2f64 Entity.java:710,5186-5188;
   * MtfFile.java:1193,1239).
   */
  readonly failedEquipment?: readonly string[];
  /** 'Mech frame facts the special-frame rules read; absent when unknown. */
  readonly mechFrame?: IMechFrameFacts;
}

/** Track and talon cells counted in one leg. */
export interface ILegGear {
  readonly location: MechLocation;
  readonly tracks: number;
  readonly talons: number;
}

export interface IMechFrameFacts {
  readonly configuration: MechConfiguration;
  /** One entry per leg of the configuration. */
  readonly legs: readonly ILegGear[];
  /** The two arms; empty for a configuration without arms. */
  readonly arms: readonly IArmGear[];
}

/** One arm's optional actuators and the gear mounted in it. */
export interface IArmGear {
  readonly location: MechLocation;
  readonly lowerArm: boolean;
  readonly hand: boolean;
  readonly mounts: readonly {
    readonly equipmentId: string;
    readonly name: string;
  }[];
}

/**
 * Single armor location entry with current and max values
 */
export interface ICriticalSlotIssue {
  readonly instanceId: string;
  readonly location?: string;
  readonly message: string;
  readonly severity: UnitValidationSeverity;
}

export interface IArmorLocationEntry {
  readonly current: number;
  readonly max: number;
  readonly displayName: string;
}

/**
 * Single slot location entry with used and max values
 */
export interface ISlotLocationEntry {
  readonly used: number;
  readonly max: number;
  readonly displayName: string;
}

/**
 * Per-location critical slot usage
 */
export type ISlotsByLocation = Record<string, ISlotLocationEntry>;

/**
 * Per-location armor allocation with current and max values
 * Uses a flexible Record to support all mech configurations:
 * - Biped: head, CT, LT, RT, LA, RA, LL, RL (+ rear torsos)
 * - Quad: head, CT, LT, RT, FLL, FRL, RLL, RRL (+ rear torsos)
 * - Tripod: head, CT, LT, RT, LA, RA, LL, RL, CL (+ rear torsos)
 * - LAM: same as Biped
 */
export type IArmorByLocation = Record<string, IArmorLocationEntry>;

/**
 * Extended validation context for unit validation
 */
export interface IUnitValidationContext {
  /** The unit being validated */
  readonly unit: IValidatableUnit;
  /** Cached unit type for quick access */
  readonly unitType: UnitType;
  /** Cached unit category */
  readonly unitCategory: UnitCategory;
  /** Unit's tech base */
  readonly techBase: TechBase;
  /** Campaign year for era validation (optional) */
  readonly campaignYear?: number;
  /** Explicit component validation year (`TestEntity.gameYear`, MegaMek 48fcb2f64 TestEntity.java:90,301-314,1613) */
  readonly validationYear?: number;
  /** Maximum allowed rules level (optional) */
  readonly rulesLevelFilter?: RulesLevel;
  /** Validation options */
  readonly options: IUnitValidationOptions;
  /** Shared cache for rule data */
  readonly cache: Map<string, unknown>;
}

/**
 * Extended validation options for unit validation
 */
export interface IUnitValidationOptions extends IValidationOptions {
  /** Campaign year for era availability checks */
  readonly campaignYear?: number;
  /** Explicit component validation year (`TestEntity.gameYear`), separate from campaign availability */
  readonly validationYear?: number;
  /**
   * What a campaign may not buy for this refit, one sentence a part. Given,
   * even empty, it takes the place of the design's own component years.
   */
  readonly campaignPartLimits?: readonly string[];
  /** Maximum rules level allowed */
  readonly rulesLevelFilter?: RulesLevel;
  /** Skip specific rule IDs */
  readonly skipRules?: string[];
  /** Maximum errors before stopping */
  readonly maxErrors?: number;
  /** Include only specific categories */
  readonly categories?: ValidationCategory[];
  /** Include only specific unit categories */
  readonly unitCategories?: UnitCategory[];
}

/**
 * Unit validation rule definition
 */
export interface IUnitValidationRule {
  /** Unique rule identifier (e.g., "VAL-UNIV-001") */
  readonly id: string;
  /** Display name */
  readonly name: string;
  /** Description of what the rule validates */
  readonly description: string;
  /** Validation category */
  readonly category: ValidationCategory;
  /** Execution priority (lower = earlier) */
  readonly priority: number;
  /** Which unit types this rule applies to, or 'ALL' for universal */
  readonly applicableUnitTypes: readonly UnitType[] | 'ALL';
  /** ID of rule this overrides (if any) */
  readonly overrides?: string;
  /** ID of rule this extends (if any) */
  readonly extends?: string;
  /** Whether the rule is currently enabled */
  readonly isEnabled: boolean;

  /** Execute the validation */
  validate(context: IUnitValidationContext): IUnitValidationRuleResult;

  /** Check if this rule can validate the given context */
  canValidate(context: IUnitValidationContext): boolean;
}

/**
 * Result from a single unit validation rule
 */
export interface IUnitValidationRuleResult {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly passed: boolean;
  readonly errors: readonly IUnitValidationError[];
  readonly warnings: readonly IUnitValidationError[];
  readonly infos: readonly IUnitValidationError[];
  readonly executionTime: number;
}

/**
 * Additional error details for validation errors.
 * Provides structured information about the validation failure.
 */
export interface IValidationErrorDetails {
  /** Numeric values involved in the error */
  readonly values?: {
    readonly expected?: number;
    readonly actual?: number;
    readonly min?: number;
    readonly max?: number;
    readonly [key: string]: number | undefined;
  };
  /** Related entity IDs */
  readonly relatedIds?: readonly string[];
  /** Location identifiers */
  readonly locations?: readonly string[];
  /** Any other contextual information */
  readonly [key: string]: unknown;
}

/**
 * Unit validation error with enhanced details
 */
export interface IUnitValidationError {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly severity: UnitValidationSeverity;
  readonly category: ValidationCategory;
  readonly message: string;
  /** Field path that caused the error */
  readonly field?: string;
  /** Expected value */
  readonly expected?: string;
  /** Actual value */
  readonly actual?: string;
  /** Suggested fix */
  readonly suggestion?: string;
  /** Additional structured details about the error */
  readonly details?: IValidationErrorDetails;
}

/**
 * Aggregated result from unit validation
 */
export interface IUnitValidationResult {
  readonly isValid: boolean;
  readonly hasCriticalErrors: boolean;
  readonly results: readonly IUnitValidationRuleResult[];
  readonly criticalErrorCount: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly totalExecutionTime: number;
  readonly validatedAt: string;
  readonly unitType: UnitType;
  readonly unitCategory: UnitCategory;
  /** Indicates if results were truncated due to maxErrors */
  readonly truncated: boolean;
}

/**
 * Rule definition for registration (simplified for rule authors)
 */
export interface IUnitValidationRuleDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ValidationCategory;
  readonly priority?: number;
  readonly applicableUnitTypes?: readonly UnitType[] | 'ALL';
  readonly overrides?: string;
  readonly extends?: string;
  readonly validate: (
    context: IUnitValidationContext,
  ) => IUnitValidationRuleResult;
  readonly canValidate?: (context: IUnitValidationContext) => boolean;
}

/**
 * Unit validation registry interface
 */
export interface IUnitValidationRegistry {
  /** Register a universal rule (applies to all unit types) */
  registerUniversalRule(rule: IUnitValidationRuleDefinition): void;

  /** Register a category rule (applies to unit category) */
  registerCategoryRule(
    category: UnitCategory,
    rule: IUnitValidationRuleDefinition,
  ): void;

  /** Register a unit-type-specific rule */
  registerUnitTypeRule(
    unitType: UnitType,
    rule: IUnitValidationRuleDefinition,
  ): void;

  /** Unregister a rule by ID */
  unregister(ruleId: string): void;

  /** Get all rules applicable to a unit type (resolved with inheritance) */
  getRulesForUnitType(unitType: UnitType): readonly IUnitValidationRule[];

  /** Get a specific rule by ID */
  getRule(ruleId: string): IUnitValidationRule | undefined;

  /** Get all universal rules */
  getUniversalRules(): readonly IUnitValidationRule[];

  /** Get category rules for a category */
  getCategoryRules(category: UnitCategory): readonly IUnitValidationRule[];

  /** Get unit-type-specific rules */
  getUnitTypeRules(unitType: UnitType): readonly IUnitValidationRule[];

  /** Enable a rule */
  enableRule(ruleId: string): void;

  /** Disable a rule */
  disableRule(ruleId: string): void;

  /** Clear all rules */
  clear(): void;

  /** Clear cached rule sets */
  clearCache(): void;
}

/**
 * Unit validation orchestrator interface
 */
export interface IUnitValidationOrchestrator {
  /** Validate a unit with full rule set */
  validate(
    unit: IValidatableUnit,
    options?: IUnitValidationOptions,
  ): IUnitValidationResult;

  /** Validate using only rules from a specific category */
  validateCategory(
    unit: IValidatableUnit,
    category: ValidationCategory,
  ): IUnitValidationResult;

  /** Validate using only rules from a specific unit category */
  validateUnitCategory(
    unit: IValidatableUnit,
    unitCategory: UnitCategory,
  ): IUnitValidationResult;

  /** Run a specific rule */
  validateRule(
    unit: IValidatableUnit,
    ruleId: string,
    options?: IUnitValidationOptions,
  ): IUnitValidationRuleResult | null;

  /** Get the registry */
  getRegistry(): IUnitValidationRegistry;
}

/**
 * Helper to create a validation error
 */
export function createUnitValidationError(
  ruleId: string,
  ruleName: string,
  severity: UnitValidationSeverity,
  category: ValidationCategory,
  message: string,
  options?: {
    field?: string;
    expected?: string;
    actual?: string;
    suggestion?: string;
    details?: IValidationErrorDetails;
  },
): IUnitValidationError {
  return {
    ruleId,
    ruleName,
    severity,
    category,
    message,
    field: options?.field,
    expected: options?.expected,
    actual: options?.actual,
    suggestion: options?.suggestion,
    details: options?.details,
  };
}

/**
 * Helper to create a validation rule result
 */
export function createUnitValidationRuleResult(
  ruleId: string,
  ruleName: string,
  errors: IUnitValidationError[],
  warnings: IUnitValidationError[],
  infos: IUnitValidationError[],
  executionTime: number,
): IUnitValidationRuleResult {
  return {
    ruleId,
    ruleName,
    passed: errors.length === 0,
    errors,
    warnings,
    infos,
    executionTime,
  };
}

/**
 * Helper to create a passing rule result
 */
export function createPassingResult(
  ruleId: string,
  ruleName: string,
  executionTime: number = 0,
): IUnitValidationRuleResult {
  return createUnitValidationRuleResult(
    ruleId,
    ruleName,
    [],
    [],
    [],
    executionTime,
  );
}
