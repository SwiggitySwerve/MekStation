/**
 * Calculation Service Utilities
 *
 * Helper functions for resolving legacy string fields on IEditableMech to
 * canonical construction enums before delegating to src/utils/construction/*.
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType as CockpitTypeCode } from '@/types/construction/CockpitType';
import { EngineType as EngineTypeCode } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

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

export function resolveCockpitType(
  cockpitType: CockpitTypeCode | string,
): CockpitTypeCode {
  if (Object.values(CockpitTypeCode).includes(cockpitType as CockpitTypeCode)) {
    return cockpitType as CockpitTypeCode;
  }
  const typeStr = cockpitType.toLowerCase();
  if (typeStr.includes('small') && typeStr.includes('command')) {
    return CockpitTypeCode.SMALL_COMMAND_CONSOLE;
  }
  if (typeStr.includes('small')) return CockpitTypeCode.SMALL;
  if (typeStr.includes('command')) return CockpitTypeCode.COMMAND_CONSOLE;
  if (typeStr.includes('torso')) return CockpitTypeCode.TORSO_MOUNTED;
  if (typeStr.includes('primitive') && typeStr.includes('industrial')) {
    return CockpitTypeCode.PRIMITIVE_INDUSTRIAL;
  }
  if (typeStr.includes('industrial')) return CockpitTypeCode.INDUSTRIAL;
  if (typeStr.includes('primitive')) return CockpitTypeCode.PRIMITIVE;
  return CockpitTypeCode.STANDARD;
}

export function resolveStructureType(
  structureType: InternalStructureType | string,
): InternalStructureType {
  if (
    Object.values(InternalStructureType).includes(
      structureType as InternalStructureType,
    )
  ) {
    return structureType as InternalStructureType;
  }
  const typeStr = structureType.toLowerCase();
  if (typeStr.includes('endo') && typeStr.includes('composite')) {
    return InternalStructureType.ENDO_COMPOSITE;
  }
  if (typeStr.includes('endo') && typeStr.includes('clan')) {
    return InternalStructureType.ENDO_STEEL_CLAN;
  }
  if (typeStr.includes('endo')) return InternalStructureType.ENDO_STEEL_IS;
  if (typeStr.includes('reinforced')) return InternalStructureType.REINFORCED;
  if (typeStr.includes('composite')) return InternalStructureType.COMPOSITE;
  if (typeStr.includes('industrial')) return InternalStructureType.INDUSTRIAL;
  return InternalStructureType.STANDARD;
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

export function resolveHeatSinkType(
  heatSinkType: HeatSinkType | string,
): HeatSinkType {
  if (Object.values(HeatSinkType).includes(heatSinkType as HeatSinkType)) {
    return heatSinkType as HeatSinkType;
  }
  const typeStr = heatSinkType.toLowerCase();
  if (typeStr.includes('double') && typeStr.includes('clan')) {
    return HeatSinkType.DOUBLE_CLAN;
  }
  if (typeStr.includes('double')) return HeatSinkType.DOUBLE_IS;
  if (typeStr.includes('compact')) return HeatSinkType.COMPACT;
  if (typeStr.includes('laser')) return HeatSinkType.LASER;
  return HeatSinkType.SINGLE;
}

/**
 * Normalize BV type string
 */
export function normalizeBVType(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '-');
}
