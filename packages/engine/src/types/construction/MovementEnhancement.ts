/**
 * Movement Enhancement Type Definitions
 *
 * Defines MASC, TSM, Supercharger, and other movement enhancers.
 * Static metadata only - for weight/slot calculations use EquipmentCalculatorService.
 *
 * @spec openspec/specs/movement-system/spec.md
 */

import { RulesLevel } from '../enums/RulesLevel';
import { TechBase } from '../enums/TechBase';

export const TSM_EQUIPMENT_ID = 'tsm';

/**
 * Movement enhancement type enumeration
 */
export enum MovementEnhancementType {
  MASC = 'MASC',
  SUPERCHARGER = 'Supercharger',
  TSM = 'Triple-Strength Myomer',
  PARTIAL_WING = 'Partial Wing',
}

/**
 * Movement enhancement definition (static metadata only)
 *
 * For weight/slot calculations, use EquipmentCalculatorService with:
 * - 'masc-is': IS MASC (tonnage / 20, rounded to nearest whole ton)
 *   Examples: 85t → 4 tons, 90t → 5 tons
 * - 'masc-clan': Clan MASC (tonnage / 25, rounded to nearest whole ton)
 * - 'supercharger': Supercharger (engineWeight × 10%, rounded to 0.5t)
 * - 'tsm': TSM (0 weight, 6 slots)
 * - 'partial-wing': Partial Wing (supply the equipment's techBase; the registry
 *   owns technology-dependent weight, slots and cost)
 */
export interface MovementEnhancementDefinition {
  readonly type: MovementEnhancementType;
  readonly name: string;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  /** Movement multiplier when active */
  readonly activeMultiplier: number;
  /** Can be used with other enhancements? */
  readonly exclusions: MovementEnhancementType[];
  /** Introduction year */
  readonly introductionYear: number;
}

/**
 * Movement enhancement definitions (static metadata)
 *
 * Weight and slot calculations are handled by EquipmentCalculatorService
 * using the formula registry in variableEquipmentFormulas.ts
 */
export const MOVEMENT_ENHANCEMENT_DEFINITIONS: readonly MovementEnhancementDefinition[] =
  [
    {
      type: MovementEnhancementType.MASC,
      name: 'Myomer Accelerator Signal Circuitry (MASC)',
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.STANDARD,
      activeMultiplier: 2.0, // sprint = walk × 2
      exclusions: [], // Can combine with Supercharger but NOT another MASC
      introductionYear: 2740,
    },
    {
      type: MovementEnhancementType.SUPERCHARGER,
      name: 'Supercharger',
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.ADVANCED,
      activeMultiplier: 2.0, // sprint = walk × 2
      exclusions: [], // Can combine with MASC
      introductionYear: 3072,
    },
    {
      type: MovementEnhancementType.TSM,
      name: 'Triple-Strength Myomer',
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.STANDARD,
      activeMultiplier: 1.5, // +2 walk MP when activated
      exclusions: [MovementEnhancementType.MASC], // Incompatible with MASC
      // MegaMek 48fcb2f64 MiscType.java:10059-10060, TechAdvancement.java:95,
      // 691-698,720-731. The approximate 3028 prototype precedes production.
      introductionYear: 3023,
    },
    {
      type: MovementEnhancementType.PARTIAL_WING,
      name: 'Partial Wing',
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.EXPERIMENTAL,
      activeMultiplier: 1.0, // Adds jump MP, doesn't multiply
      exclusions: [],
      introductionYear: 3067,
    },
  ] as const;

/**
 * Get movement enhancement definition by type
 */
export function getMovementEnhancementDefinition(
  type: MovementEnhancementType,
): MovementEnhancementDefinition | undefined {
  return MOVEMENT_ENHANCEMENT_DEFINITIONS.find((def) => def.type === type);
}

/** Only return verified prototype dates. Other mounts use the live catalog. */
export function getEnhancementPrototypeYear(
  equipmentId: string,
  techBase: TechBase,
): number | undefined {
  if (equipmentId !== TSM_EQUIPMENT_ID) return undefined;
  const tsm = getMovementEnhancementDefinition(MovementEnhancementType.TSM);
  return tsm?.techBase === techBase ? tsm.introductionYear : undefined;
}

/**
 * Validate movement enhancement compatibility
 */
export function validateEnhancementCombination(
  enhancements: MovementEnhancementType[],
): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Check for duplicates
  const uniqueTypes = new Set(enhancements);
  if (uniqueTypes.size !== enhancements.length) {
    errors.push('Cannot have multiple of the same movement enhancement');
  }

  // Check exclusions
  for (const type of enhancements) {
    const def = getMovementEnhancementDefinition(type);
    if (def) {
      for (const exclusion of def.exclusions) {
        if (enhancements.includes(exclusion)) {
          errors.push(`${type} is incompatible with ${exclusion}`);
        }
      }
    }
  }

  return { isValid: errors.length === 0, errors };
}
