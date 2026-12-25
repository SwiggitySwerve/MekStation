/**
 * Movement Calculations
 *
 * Functions for calculating movement points and related values.
 */

import { RulesLevel } from '../../types/enums/RulesLevel';
import { TechBase } from '../../types/enums/TechBase';
import { isStandardTSMName } from '../equipment/equipmentNameKeys';
import {
  calculateMechRunMP,
  calculateMaxRunMPWithModifiers,
  isHardenedArmor,
  type MovementModifiers,
} from './mechMovement';
import { roundSupportComponentWeight } from './vehicle/supportRounding';

export { calculateMaxRunMPWithModifiers };
export type { MovementModifiers };

/**
 * Calculate run MP from walk MP
 *
 * runMP = ceil(walkMP × 1.5), less 1 for a BattleMech in hardened armor
 *
 * @param walkMP - Walking movement points
 * @param mechArmorType - A BattleMech's armor type, in catalog or display spelling
 * @returns Run MP
 */
export function calculateRunMP(walkMP: number, mechArmorType?: string): number {
  if (walkMP <= 0) {
    return 0;
  }
  return calculateMechRunMP(walkMP, {
    hardenedArmor: isHardenedArmor(mechArmorType),
  });
}

// Movement Enhancement System

export const MOVEMENT_ENHANCEMENT_MODIFIERS: Record<
  'masc' | 'supercharger' | 'tsm',
  MovementModifiers
> = {
  masc: { runMultiplierBonus: 0.5, flatMPBonus: 0 },
  supercharger: { runMultiplierBonus: 0.5, flatMPBonus: 0 },
  tsm: { runMultiplierBonus: 0, flatMPBonus: 1 },
};

/** Whether an equipment name is a mount of each enhancement above. */
const MOUNTS_ENHANCEMENT: Record<
  keyof typeof MOVEMENT_ENHANCEMENT_MODIFIERS,
  (name: string) => boolean
> = {
  masc: (name) => name.toLowerCase().includes('masc'),
  supercharger: (name) => name.toLowerCase().includes('supercharger'),
  tsm: isStandardTSMName,
};

/** Sums the bonus of each enhancement the names mount, once however often listed. */
export function getMovementModifiersFromEquipment(
  equipmentNames: string[],
): MovementModifiers {
  const result: MovementModifiers = { runMultiplierBonus: 0, flatMPBonus: 0 };

  for (const key of ['masc', 'supercharger', 'tsm'] as const) {
    if (!equipmentNames.some(MOUNTS_ENHANCEMENT[key])) continue;
    result.runMultiplierBonus +=
      MOVEMENT_ENHANCEMENT_MODIFIERS[key].runMultiplierBonus;
    result.flatMPBonus += MOVEMENT_ENHANCEMENT_MODIFIERS[key].flatMPBonus;
  }

  return result;
}

/**
 * Jump jet type enumeration
 */
export enum JumpJetType {
  STANDARD = 'Standard',
  IMPROVED = 'Improved',
  PROTOTYPE_IMPROVED = 'Prototype Improved',
  MECHANICAL = 'Mechanical Jump Boosters',
}

/**
 * Jump jet definition
 */
export interface JumpJetDefinition {
  readonly type: JumpJetType;
  readonly name: string;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  /** Slots per jump jet */
  readonly slotsPerJump: number;
  /** Weight multiplier based on tonnage class */
  readonly getWeight: (tonnage: number) => number;
  /** Introduction year */
  readonly introductionYear: number;
}

/** Tons of one standard jet by tonnage class (MiscType.java:867-890, 48fcb2f64). */
const standardJetWeight = (tonnage: number): number => {
  if (tonnage <= 55) return 0.5;
  if (tonnage <= 85) return 1.0;
  return 2.0;
};

/**
 * Jump jet definitions
 */
export const JUMP_JET_DEFINITIONS: readonly JumpJetDefinition[] = [
  {
    type: JumpJetType.STANDARD,
    name: 'Standard Jump Jet',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    slotsPerJump: 1,
    getWeight: standardJetWeight,
    introductionYear: 2471,
  },
  {
    type: JumpJetType.IMPROVED,
    name: 'Improved Jump Jet',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    slotsPerJump: 2,
    getWeight: (tonnage) => 2 * standardJetWeight(tonnage),
    introductionYear: 3069,
  },
  {
    // MiscType.java:867-890,1954-1977 (48fcb2f64): the size of a standard jet.
    type: JumpJetType.PROTOTYPE_IMPROVED,
    name: 'Prototype Improved Jump Jet',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    slotsPerJump: 1,
    getWeight: standardJetWeight,
    introductionYear: 3020,
  },
  {
    type: JumpJetType.MECHANICAL,
    name: 'Mechanical Jump Boosters',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    slotsPerJump: 1,
    getWeight: (tonnage) => tonnage * 0.05,
    introductionYear: 3060,
  },
] as const;

/**
 * Get jump jet definition by type
 */
export function getJumpJetDefinition(
  type: JumpJetType,
): JumpJetDefinition | undefined {
  return JUMP_JET_DEFINITIONS.find((def) => def.type === type);
}

/**
 * Calculate jump jet weight
 *
 * @param tonnage - Unit tonnage
 * @param jumpMP - Jump movement points
 * @param jumpJetType - Type of jump jets
 * @returns Total weight in tons
 */
export function calculateJumpJetWeight(
  tonnage: number,
  jumpMP: number,
  jumpJetType: JumpJetType,
): number {
  const definition = getJumpJetDefinition(jumpJetType);
  if (!definition) {
    return jumpMP * 0.5;
  }

  const weight = jumpMP * definition.getWeight(tonnage);
  // MiscType.java:684-687 (48fcb2f64). Round the complete variable-size booster once.
  return jumpJetType === JumpJetType.MECHANICAL
    ? roundSupportComponentWeight(weight, tonnage, false)
    : weight;
}

/**
 * Calculate jump jet slots
 *
 * @param jumpMP - Jump movement points
 * @param jumpJetType - Type of jump jets
 * @returns Total critical slots
 */
export function calculateJumpJetSlots(
  jumpMP: number,
  jumpJetType: JumpJetType,
): number {
  const definition = getJumpJetDefinition(jumpJetType);
  if (!definition) {
    return jumpMP;
  }

  return jumpMP * definition.slotsPerJump;
}

/** Whether the jets may jump as far as the 'Mech runs, not only as it walks. */
export const jumpsAsFarAsItRuns = (type: JumpJetType): boolean =>
  type === JumpJetType.IMPROVED || type === JumpJetType.PROTOTYPE_IMPROVED;

/**
 * Get maximum jump MP (TestMek.java:140-154, 48fcb2f64)
 *
 * Standard: max = walkMP
 * Improved and prototype improved: max = runMP = ceil(walkMP × 1.5)
 *
 * @param walkMP - Walk movement points
 * @param jumpJetType - Type of jump jets
 * @returns Maximum jump MP
 */
export function getMaxJumpMP(walkMP: number, jumpJetType: JumpJetType): number {
  return jumpsAsFarAsItRuns(jumpJetType) ? calculateMechRunMP(walkMP) : walkMP;
}

/**
 * Validate jump configuration
 *
 * @param walkMP - Walk MP
 * @param jumpMP - Jump MP
 * @param jumpJetType - Type of jump jets
 * @returns Validation result
 */
export function validateJumpConfiguration(
  walkMP: number,
  jumpMP: number,
  jumpJetType: JumpJetType,
): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (jumpMP < 0) {
    errors.push('Jump MP cannot be negative');
  } else if (!Number.isInteger(jumpMP)) {
    errors.push('Jump MP must be a whole number');
  }

  const maxJump = getMaxJumpMP(walkMP, jumpJetType);
  if (jumpMP > maxJump) {
    errors.push(
      `Jump MP (${jumpMP}) exceeds maximum (${maxJump}) for ${jumpJetType}`,
    );
  }

  return { isValid: errors.length === 0, errors };
}
