/**
 * Calculation Service Utilities
 *
 * Helper functions for type checking, multiplier calculations, and resolving
 * legacy string fields to canonical construction enums.
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType as CockpitTypeCode } from '@/types/construction/CockpitType';
import { EngineType as EngineTypeCode } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

import {
  COCKPIT_COST_STANDARD,
  COCKPIT_COST_SMALL,
  COCKPIT_COST_COMMAND_CONSOLE,
  STRUCTURE_COST_MULTIPLIER_STANDARD,
  STRUCTURE_COST_MULTIPLIER_ENDO_STEEL,
  STRUCTURE_COST_MULTIPLIER_ENDO_COMPOSITE,
  ARMOR_COST_MULTIPLIER_STANDARD,
  ARMOR_COST_MULTIPLIER_FERRO_FIBROUS,
  ARMOR_COST_MULTIPLIER_STEALTH,
  ARMOR_COST_MULTIPLIER_REACTIVE,
  ARMOR_COST_MULTIPLIER_REFLECTIVE,
} from './constructionConstants';

/**
 * Check if a heat sink type is a double heat sink variant
 */
export function isDoubleHeatSink(heatSinkType: HeatSinkType | string): boolean {
  if (
    heatSinkType === HeatSinkType.DOUBLE_IS ||
    heatSinkType === HeatSinkType.DOUBLE_CLAN
  ) {
    return true;
  }
  if (typeof heatSinkType === 'string') {
    return heatSinkType.toLowerCase().includes('double');
  }
  return false;
}

/**
 * Get engine cost multiplier based on engine type
 */
export function getEngineCostMultiplier(
  engineType: EngineTypeCode | string,
): number {
  const typeStr =
    typeof engineType === 'string' ? engineType.toLowerCase() : engineType;

  // Check enum values first
  if (
    engineType === EngineTypeCode.XL_IS ||
    engineType === EngineTypeCode.XL_CLAN
  )
    return 2.0;
  if (engineType === EngineTypeCode.LIGHT) return 1.5;
  if (engineType === EngineTypeCode.XXL) return 3.0;
  if (engineType === EngineTypeCode.COMPACT) return 1.5;

  // Check legacy string values
  if (typeof typeStr === 'string') {
    if (typeStr.includes('xxl')) return 3.0;
    if (typeStr.includes('xl')) return 2.0;
    if (typeStr.includes('light')) return 1.5;
    if (typeStr.includes('compact')) return 1.5;
  }

  return 1.0;
}

/**
 * Get gyro cost multiplier based on gyro type
 */
export function getGyroCostMultiplier(gyroType: GyroType | string): number {
  // Check enum values first
  if (gyroType === GyroType.XL) return 2.0;
  if (gyroType === GyroType.COMPACT) return 4.0;
  if (gyroType === GyroType.HEAVY_DUTY) return 0.5;

  // Check legacy string values
  if (typeof gyroType === 'string') {
    const typeStr = gyroType.toLowerCase();
    if (typeStr.includes('xl')) return 2.0;
    if (typeStr.includes('compact')) return 4.0;
    if (typeStr.includes('heavy')) return 0.5;
  }

  return 1.0;
}

/**
 * Get cockpit cost based on cockpit type
 */
export function getCockpitCost(cockpitType: CockpitTypeCode | string): number {
  if (cockpitType === CockpitTypeCode.SMALL) return COCKPIT_COST_SMALL;
  if (cockpitType === CockpitTypeCode.COMMAND_CONSOLE)
    return COCKPIT_COST_COMMAND_CONSOLE;

  if (typeof cockpitType === 'string') {
    const typeStr = cockpitType.toLowerCase();
    if (typeStr.includes('small')) return COCKPIT_COST_SMALL;
    if (typeStr.includes('command')) return COCKPIT_COST_COMMAND_CONSOLE;
  }

  return COCKPIT_COST_STANDARD;
}

/**
 * Get structure cost multiplier based on structure type
 */
export function getStructureCostMultiplier(
  structureType: InternalStructureType | string,
): number {
  if (
    structureType === InternalStructureType.ENDO_STEEL_IS ||
    structureType === InternalStructureType.ENDO_STEEL_CLAN
  )
    return STRUCTURE_COST_MULTIPLIER_ENDO_STEEL;
  if (structureType === InternalStructureType.ENDO_COMPOSITE)
    return STRUCTURE_COST_MULTIPLIER_ENDO_COMPOSITE;

  if (typeof structureType === 'string') {
    if (structureType.toLowerCase().includes('endo'))
      return STRUCTURE_COST_MULTIPLIER_ENDO_STEEL;
  }

  return STRUCTURE_COST_MULTIPLIER_STANDARD;
}

/**
 * Get armor cost multiplier based on armor type
 */
export function getArmorCostMultiplier(
  armorType: ArmorTypeEnum | string,
): number {
  if (
    armorType === ArmorTypeEnum.FERRO_FIBROUS_IS ||
    armorType === ArmorTypeEnum.FERRO_FIBROUS_CLAN ||
    armorType === ArmorTypeEnum.LIGHT_FERRO ||
    armorType === ArmorTypeEnum.HEAVY_FERRO
  )
    return ARMOR_COST_MULTIPLIER_FERRO_FIBROUS;
  if (armorType === ArmorTypeEnum.STEALTH) return ARMOR_COST_MULTIPLIER_STEALTH;
  if (armorType === ArmorTypeEnum.REACTIVE)
    return ARMOR_COST_MULTIPLIER_REACTIVE;
  if (armorType === ArmorTypeEnum.REFLECTIVE)
    return ARMOR_COST_MULTIPLIER_REFLECTIVE;

  if (typeof armorType === 'string') {
    const typeStr = armorType.toLowerCase();
    if (typeStr.includes('ferro')) return ARMOR_COST_MULTIPLIER_FERRO_FIBROUS;
    if (typeStr.includes('stealth')) return ARMOR_COST_MULTIPLIER_STEALTH;
    if (typeStr.includes('reactive')) return ARMOR_COST_MULTIPLIER_REACTIVE;
    if (typeStr.includes('reflective')) return ARMOR_COST_MULTIPLIER_REFLECTIVE;
  }

  return ARMOR_COST_MULTIPLIER_STANDARD;
}

/**
 * Resolve legacy string fields on IEditableMech to canonical construction
 * enums before delegating to the src/utils/construction/* weight owners.
 */
export function resolveEngineType(
  engineType: EngineTypeCode | string,
): EngineTypeCode {
  if (Object.values(EngineTypeCode).includes(engineType as EngineTypeCode)) {
    return engineType as EngineTypeCode;
  }
  const typeUpper = engineType.toUpperCase();
  if (typeUpper.includes('XL') && typeUpper.includes('CLAN')) {
    return EngineTypeCode.XL_CLAN;
  }
  if (typeUpper.includes('XXL')) return EngineTypeCode.XXL;
  if (typeUpper.includes('XL')) return EngineTypeCode.XL_IS;
  if (typeUpper.includes('LIGHT')) return EngineTypeCode.LIGHT;
  if (typeUpper.includes('COMPACT')) return EngineTypeCode.COMPACT;
  if (typeUpper.includes('ICE') || typeUpper.includes('COMBUSTION')) {
    return EngineTypeCode.ICE;
  }
  if (typeUpper.includes('FUEL')) return EngineTypeCode.FUEL_CELL;
  if (typeUpper.includes('FISSION')) return EngineTypeCode.FISSION;
  return EngineTypeCode.STANDARD;
}

export function resolveGyroType(gyroType: GyroType | string): GyroType {
  if (Object.values(GyroType).includes(gyroType as GyroType)) {
    return gyroType as GyroType;
  }
  const typeStr = gyroType.toLowerCase();
  if (typeStr.includes('superheavy')) return GyroType.SUPERHEAVY;
  if (typeStr.includes('heavy')) return GyroType.HEAVY_DUTY;
  if (typeStr.includes('compact')) return GyroType.COMPACT;
  if (typeStr.includes('xl')) return GyroType.XL;
  if (typeStr.trim() === 'none') return GyroType.NONE;
  return GyroType.STANDARD;
}

export function resolveArmorType(
  armorType: ArmorTypeEnum | string,
): ArmorTypeEnum {
  if (Object.values(ArmorTypeEnum).includes(armorType as ArmorTypeEnum)) {
    return armorType as ArmorTypeEnum;
  }
  const typeStr = armorType.toLowerCase();
  if (typeStr.includes('heavy') && typeStr.includes('ferro')) {
    return ArmorTypeEnum.HEAVY_FERRO;
  }
  if (typeStr.includes('light') && typeStr.includes('ferro')) {
    return ArmorTypeEnum.LIGHT_FERRO;
  }
  if (typeStr.includes('ferro') && typeStr.includes('clan')) {
    return ArmorTypeEnum.FERRO_FIBROUS_CLAN;
  }
  if (typeStr.includes('ferro')) return ArmorTypeEnum.FERRO_FIBROUS_IS;
  if (typeStr.includes('stealth')) return ArmorTypeEnum.STEALTH;
  if (typeStr.includes('reactive')) return ArmorTypeEnum.REACTIVE;
  if (typeStr.includes('reflective')) return ArmorTypeEnum.REFLECTIVE;
  if (typeStr.includes('hardened')) return ArmorTypeEnum.HARDENED;
  return ArmorTypeEnum.STANDARD;
}

/**
 * Normalize BV type string
 */
export function normalizeBVType(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '-');
}
