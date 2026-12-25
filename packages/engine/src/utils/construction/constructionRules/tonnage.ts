/**
 * Tonnage Validation and Weight Calculations
 *
 * Tonnage validation, structural weight, remaining tonnage, and armor weight calculations.
 */

import { BATTLEMECH_TONNAGE } from '@/services/construction/constructionConstants';
import {
  type ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import { getCockpitDefinition } from '@/types/construction/CockpitType';
import { getMechConversionWeight } from '@/types/construction/lamConfig';
import { formatTonnage, tonnageDifference } from '@/utils/physical/tonnage';

import type {
  ConstructionStepResult,
  MechBuildConfig,
  StructuralComponents,
} from './types';

import { calculateArmorWeight } from '../armorCalculations';
import {
  calculateEngineWeight,
  calculateRatedWalkMP,
} from '../engineCalculations';
import { calculateGyroWeight } from '../gyroCalculations';
import { getHeatSinkSummary } from '../heatSinkCalculations';
import {
  calculateJumpJetWeight,
  calculateJumpJetSlots,
  JumpJetType,
  validateJumpConfiguration,
} from '../movementCalculations';
import {
  calculateStructureWeight,
  frankenJumpJetTonnage,
} from '../structureCalculations';

/**
 * Determine if a unit is a Superheavy BattleMech based on tonnage.
 * All superheavy-specific rules are gated on this classification.
 */
export function isSuperHeavy(tonnage: number): boolean {
  return tonnage > 100;
}

/**
 * Calculate the number of critical entries consumed by equipment on a superheavy mech.
 * Standard mechs use criticalSlots directly; superheavy mechs use ceil(N/2).
 */
export function getEquipmentCritEntries(
  criticalSlots: number,
  superheavy: boolean,
): number {
  if (!superheavy) return criticalSlots;
  return Math.ceil(criticalSlots / 2);
}

/**
 * Step 1: Choose tonnage
 * Valid tonnages: 10-200 in 5-ton increments
 * (10-15 ultralight, 20-100 standard, 105-200 superheavy)
 */
export function validateTonnage(tonnage: number): ConstructionStepResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { min, max, step } = BATTLEMECH_TONNAGE;

  if (!Number.isFinite(tonnage)) {
    errors.push(
      `Tonnage must be a finite number (got ${formatTonnage(tonnage)})`,
    );
  } else {
    if (tonnage < min || tonnage > max) {
      errors.push(`Tonnage must be between ${min} and ${max} (got ${tonnage})`);
    }
    if (tonnage % step !== 0) {
      errors.push(`Tonnage must be a multiple of ${step} (got ${tonnage})`);
    }
    // Warn for tonnages in the "gap" between standard and superheavy (101-104)
    if (tonnage > 100 && tonnage < 105) {
      errors.push(
        `Tonnage 101-104 is invalid. Superheavy mechs start at 105 tons (got ${tonnage})`,
      );
    }
    if (isSuperHeavy(tonnage)) {
      warnings.push(
        'Superheavy mech: requires SUPERHEAVY cockpit and gyro, double-slot critical system active',
      );
    }
  }

  return {
    step: 1,
    name: 'Choose Tonnage',
    weight: 0,
    criticalSlots: 0,
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Step 7: Install armor
 */
export function calculateArmor(
  armorType: ArmorTypeEnum,
  totalArmorPoints: number,
  _tonnage: number,
): ConstructionStepResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const definition = getArmorDefinition(armorType);
  if (!definition) {
    errors.push(`Unknown armor type: ${armorType}`);
    return {
      step: 7,
      name: 'Armor',
      weight: 0,
      criticalSlots: 0,
      isValid: false,
      errors,
      warnings,
    };
  }

  const weight = calculateArmorWeight(totalArmorPoints, armorType);
  const criticalSlots = definition.criticalSlots;

  // Maximum armor check would need structure points which we don't have here
  // That's handled in full validation

  return {
    step: 7,
    name: 'Armor',
    weight,
    criticalSlots,
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}

/** A FrankenMek's placed jump jets weigh by their location's donor tonnage
 * (MiscType.java:856-865); unplaced jets and boosters weigh by the whole 'Mech. */
function installedJumpJetWeight(
  config: StructuralComponents,
  installed: number,
  type: JumpJetType,
): number {
  const { tonnage, frankenStructure, jumpJetLocations = [] } = config;
  const donors = frankenStructure?.locationTonnage;
  if (!donors || type === JumpJetType.MECHANICAL)
    return calculateJumpJetWeight(tonnage, installed, type);
  const placed = jumpJetLocations.slice(0, installed);
  return placed.reduce(
    (total, location) =>
      total +
      calculateJumpJetWeight(
        frankenJumpJetTonnage(tonnage, donors, location),
        1,
        type,
      ),
    calculateJumpJetWeight(tonnage, installed - placed.length, type),
  );
}

function movementTerms(config: StructuralComponents) {
  const {
    tonnage,
    jumpMP,
    configuration,
    lamType,
    jumpJetType = JumpJetType.STANDARD,
  } = config;
  const installed = Number.isInteger(jumpMP) && jumpMP > 0 ? jumpMP : 0;
  return {
    conversionWeight: getMechConversionWeight(tonnage, configuration, lamType),
    jumpJetWeight: installedJumpJetWeight(config, installed, jumpJetType),
    jumpJetSlots: calculateJumpJetSlots(installed, jumpJetType),
  };
}

/** Campaign builds describe jets and conversion gear. Legacy entries omit the
 * subtypes and use the same standard equipment defaults as the refit editor. */
export function calculateMovementEquipment(
  config: MechBuildConfig,
): ConstructionStepResult {
  const { tonnage, jumpMP, jumpJetType = JumpJetType.STANDARD } = config;
  const walkMP = calculateRatedWalkMP(
    config.engineRating,
    tonnage,
    config.cockpitType,
  );
  const validation = validateJumpConfiguration(walkMP, jumpMP, jumpJetType);
  const terms = movementTerms(config);
  return {
    step: 8,
    name: 'Movement equipment',
    weight: terms.conversionWeight + terms.jumpJetWeight,
    criticalSlots: terms.jumpJetSlots,
    ...validation,
    warnings: [],
  };
}

export interface MechWeightBreakdown {
  readonly engineWeight: number;
  readonly gyroWeight: number;
  readonly structureWeight: number;
  readonly cockpitWeight: number;
  readonly heatSinkWeight: number;
  readonly armorWeight: number;
  readonly jumpJetWeight: number;
  readonly conversionWeight: number;
  readonly retainedEquipmentWeight: number;
  readonly totalStructuralWeight: number;
}

/** The editor supplies purchased armor directly. Construction supplies the
 * tonnage of its armor points. Both describe the installed jets here. */
export function getMechWeightBreakdown(
  config: StructuralComponents,
  armorWeight: number,
  retainedEquipmentWeight = 0,
  engineWeight = calculateEngineWeight(config.engineRating, config.engineType),
): {
  weights: MechWeightBreakdown;
  heatSinkSummary: ReturnType<typeof getHeatSinkSummary>;
  jumpJetSlots: number;
} {
  const structureWeight = calculateStructureWeight(
    config.tonnage,
    config.internalStructureType,
    config,
  );
  const gyroWeight = calculateGyroWeight(config.engineRating, config.gyroType);
  const cockpitWeight = getCockpitDefinition(config.cockpitType)?.weight ?? 3;

  const heatSinkSummary = getHeatSinkSummary(
    config.totalHeatSinks,
    config.heatSinkType,
    config.engineRating,
    config.engineType,
  );
  const { jumpJetWeight, conversionWeight, jumpJetSlots } =
    movementTerms(config);
  const heatSinkWeight = heatSinkSummary.weight;
  const totalStructuralWeight =
    engineWeight +
    gyroWeight +
    structureWeight +
    cockpitWeight +
    heatSinkWeight +
    armorWeight +
    jumpJetWeight +
    retainedEquipmentWeight +
    conversionWeight;
  return {
    weights: {
      engineWeight,
      gyroWeight,
      structureWeight,
      cockpitWeight,
      heatSinkWeight,
      armorWeight,
      jumpJetWeight,
      conversionWeight,
      retainedEquipmentWeight,
      totalStructuralWeight,
    },
    heatSinkSummary,
    jumpJetSlots,
  };
}

/** Calculate total weight of structural components. */
export function calculateStructuralWeight(config: MechBuildConfig): number {
  return getMechWeightBreakdown(
    config,
    calculateArmorWeight(config.totalArmorPoints, config.armorType),
  ).weights.totalStructuralWeight;
}

/**
 * Calculate remaining tonnage for weapons/equipment
 */
export function calculateRemainingTonnage(config: MechBuildConfig): number {
  const structuralWeight = calculateStructuralWeight(config);
  const remaining = tonnageDifference(config.tonnage, structuralWeight);
  return Number.isFinite(remaining) ? Math.max(0, remaining) : Number.NaN;
}
