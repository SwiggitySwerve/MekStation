/**
 * C-Bill Cost Calculation Utilities
 *
 * Implements TechManual cost formulas for BattleMech construction.
 *
 * @spec openspec/specs/construction-services/spec.md
 */

import { ArmorTypeEnum } from '../../types/construction/ArmorType';
import { CockpitType } from '../../types/construction/CockpitType';
import { EngineType } from '../../types/construction/EngineType';
import { GyroType } from '../../types/construction/GyroType';
import { HeatSinkType } from '../../types/construction/HeatSinkType';
import { InternalStructureType } from '../../types/construction/InternalStructureType';
import { calculateArmorCost } from './armorCalculations';

// ============================================================================
// COST MULTIPLIERS (from TechManual)
// ============================================================================

/**
 * Engine cost multipliers by type
 * Base formula: (rating^2) × 5000 × multiplier
 */
export const ENGINE_COST_MULTIPLIERS: Record<EngineType, number> = {
  [EngineType.STANDARD]: 1.0,
  [EngineType.XL_IS]: 2.0,
  [EngineType.XL_CLAN]: 2.0,
  [EngineType.LIGHT]: 1.5,
  [EngineType.XXL]: 3.0,
  [EngineType.COMPACT]: 1.5,
  [EngineType.ICE]: 0.3,
  [EngineType.FUEL_CELL]: 0.35,
  [EngineType.FISSION]: 0.75,
};

/**
 * Gyro cost per base ton (ceil(engineRating / 100)) by type.
 * MegaMek 48fcb2f64 MekCostCalculator.java:95-103:
 *   STANDARD:   300,000 * base
 *   XL:         750,000 * base * 0.5  = 375,000 * base
 *   COMPACT:    400,000 * base * 1.5  = 600,000 * base
 *   HEAVY_DUTY: 500,000 * base * 2.0  = 1,000,000 * base
 *   SUPERHEAVY: 500,000 * base * 2.0  = 1,000,000 * base
 *   NONE:       0
 */
export const GYRO_COST_PER_BASE_TON: Record<GyroType, number> = {
  [GyroType.STANDARD]: 300_000,
  [GyroType.XL]: 375_000,
  [GyroType.COMPACT]: 600_000,
  [GyroType.HEAVY_DUTY]: 1_000_000,
  [GyroType.SUPERHEAVY]: 1_000_000,
  [GyroType.NONE]: 0,
};

/**
 * Gyro cost multipliers relative to Standard (300,000 C-Bills/base ton).
 * Derived from MegaMek 48fcb2f64 MekCostCalculator.java:95-103.
 */
export const GYRO_COST_MULTIPLIERS: Record<GyroType, number> = {
  [GyroType.STANDARD]: 1.0,
  [GyroType.XL]: 1.25,
  [GyroType.COMPACT]: 2.0,
  [GyroType.HEAVY_DUTY]: 1_000_000 / 300_000,
  [GyroType.SUPERHEAVY]: 1_000_000 / 300_000,
  [GyroType.NONE]: 0,
};

/**
 * Internal structure cost per ton by type
 */
export const STRUCTURE_COST_PER_TON: Record<InternalStructureType, number> = {
  [InternalStructureType.STANDARD]: 400,
  [InternalStructureType.ENDO_STEEL_IS]: 1600,
  [InternalStructureType.ENDO_STEEL_CLAN]: 1600,
  [InternalStructureType.ENDO_COMPOSITE]: 1600,
  [InternalStructureType.REINFORCED]: 6400,
  [InternalStructureType.COMPOSITE]: 1600,
  [InternalStructureType.INDUSTRIAL]: 300,
};

// Armor cost is calculated via calculateArmorCost from armorCalculations.ts

/**
 * Cockpit costs by type
 */
export const COCKPIT_COSTS: Record<CockpitType, number> = {
  [CockpitType.STANDARD]: 200000,
  [CockpitType.SMALL]: 175000,
  [CockpitType.COMMAND_CONSOLE]: 500000,
  [CockpitType.TORSO_MOUNTED]: 750000,
  [CockpitType.INDUSTRIAL]: 100000,
  [CockpitType.PRIMITIVE]: 100000,
  [CockpitType.SUPER_HEAVY]: 300000,
  [CockpitType.INTERFACE]: 200000, // MekCostCalculator.java:54-77 (default).
  [CockpitType.VRRP]: 1250000, // 48fcb2f64 MekCostCalculator.java:65.
  [CockpitType.PRIMITIVE_INDUSTRIAL]: 100000, // 48fcb2f64 MekCostCalculator.java:66.
  // Additional native identities: 48fcb2f64 MekCostCalculator.java:54-77.
  [CockpitType.DUAL]: 40000,
  [CockpitType.TRIPOD]: 400000,
  [CockpitType.QUADVEE]: 375000,
  [CockpitType.SUPER_HEAVY_TRIPOD]: 500000,
  [CockpitType.SUPER_HEAVY_INDUSTRIAL]: 200000,
  [CockpitType.SUPER_HEAVY_COMMAND_CONSOLE]: 800000,
  [CockpitType.SMALL_COMMAND_CONSOLE]: 675000,
  [CockpitType.TRIPOD_INDUSTRIAL]: 300000,
  [CockpitType.SUPER_HEAVY_TRIPOD_INDUSTRIAL]: 400000,
};

/**
 * Heat sink costs by type
 */
export const HEAT_SINK_COSTS: Record<HeatSinkType, number> = {
  [HeatSinkType.SINGLE]: 2000,
  [HeatSinkType.DOUBLE_IS]: 6000,
  [HeatSinkType.DOUBLE_CLAN]: 6000,
  [HeatSinkType.COMPACT]: 3000,
  [HeatSinkType.LASER]: 6000,
};

// ============================================================================
// COST CALCULATION FUNCTIONS
// ============================================================================

/**
 * Calculate engine cost
 * Formula: (rating^2) × 5000 × type_multiplier
 */
export function calculateEngineCost(rating: number, type: EngineType): number {
  const multiplier = ENGINE_COST_MULTIPLIERS[type] ?? 1.0;
  return Math.round(rating * rating * 5000 * multiplier);
}

/**
 * Calculate gyro cost
 * MegaMek 48fcb2f64 MekCostCalculator.java:95-103.
 */
export function calculateGyroCost(
  engineRating: number,
  type: GyroType,
): number {
  const costPerBaseTon = GYRO_COST_PER_BASE_TON[type] ?? 300_000;
  const gyroTonnage = Math.ceil(engineRating / 100);
  return Math.round(gyroTonnage * costPerBaseTon);
}

/**
 * Calculate internal structure cost
 * Formula: tonnage × cost_per_ton
 */
export function calculateStructureCost(
  tonnage: number,
  type: InternalStructureType,
): number {
  const costPerTon = STRUCTURE_COST_PER_TON[type] ?? 400;
  return Math.round(tonnage * costPerTon);
}

// Note: calculateArmorCost is already defined in armorCalculations.ts
// Use: import { calculateArmorCost } from './armorCalculations';

/**
 * Calculate cockpit cost
 */
export function calculateCockpitCost(type: CockpitType): number {
  return COCKPIT_COSTS[type] ?? 200000;
}

/**
 * Calculate heat sink cost (external heat sinks only)
 * Integral heat sinks in the engine are free
 */
export function calculateHeatSinkCost(
  externalCount: number,
  type: HeatSinkType,
): number {
  const costEach = HEAT_SINK_COSTS[type] ?? 2000;
  return externalCount * costEach;
}

/**
 * Calculate base chassis cost
 * Formula: tonnage × 10000
 */
export function calculateChassisCost(tonnage: number): number {
  return tonnage * 10000;
}

/**
 * Unit cost calculation config
 */
export interface UnitCostConfig {
  tonnage: number;
  engineRating: number;
  engineType: EngineType;
  gyroType: GyroType;
  structureType: InternalStructureType;
  armorType: ArmorTypeEnum;
  totalArmorPoints: number;
  cockpitType: CockpitType;
  heatSinkType: HeatSinkType;
  externalHeatSinks: number;
  equipmentCost: number;
}

/**
 * Calculate total unit cost
 */
export function calculateTotalCost(config: UnitCostConfig): number {
  const chassis = calculateChassisCost(config.tonnage);
  const engine = calculateEngineCost(config.engineRating, config.engineType);
  const gyro = calculateGyroCost(config.engineRating, config.gyroType);
  const structure = calculateStructureCost(
    config.tonnage,
    config.structureType,
  );
  const armor = calculateArmorCost(config.totalArmorPoints, config.armorType);
  const cockpit = calculateCockpitCost(config.cockpitType);
  const heatSinks = calculateHeatSinkCost(
    config.externalHeatSinks,
    config.heatSinkType,
  );

  return (
    chassis +
    engine +
    gyro +
    structure +
    armor +
    cockpit +
    heatSinks +
    config.equipmentCost
  );
}

/**
 * Cost breakdown for display
 */
export interface CostBreakdown {
  chassis: number;
  engine: number;
  gyro: number;
  structure: number;
  armor: number;
  cockpit: number;
  heatSinks: number;
  equipment: number;
  total: number;
}

/**
 * Get detailed cost breakdown
 */
export function getCostBreakdown(config: UnitCostConfig): CostBreakdown {
  const chassis = calculateChassisCost(config.tonnage);
  const engine = calculateEngineCost(config.engineRating, config.engineType);
  const gyro = calculateGyroCost(config.engineRating, config.gyroType);
  const structure = calculateStructureCost(
    config.tonnage,
    config.structureType,
  );
  const armor = calculateArmorCost(config.totalArmorPoints, config.armorType);
  const cockpit = calculateCockpitCost(config.cockpitType);
  const heatSinks = calculateHeatSinkCost(
    config.externalHeatSinks,
    config.heatSinkType,
  );

  return {
    chassis,
    engine,
    gyro,
    structure,
    armor,
    cockpit,
    heatSinks,
    equipment: config.equipmentCost,
    total:
      chassis +
      engine +
      gyro +
      structure +
      armor +
      cockpit +
      heatSinks +
      config.equipmentCost,
  };
}
