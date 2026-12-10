import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';

import { ceilToHalfTon } from '../../physical/weightUtils';

export function calculateArmorWeight(
  armorPoints: number,
  armorType: ArmorTypeEnum,
): number {
  const definition = getArmorDefinition(armorType);
  if (!definition) {
    return ceilToHalfTon(armorPoints / 16);
  }
  return ceilToHalfTon(armorPoints / definition.pointsPerTon);
}

export function calculateArmorPoints(
  tonnage: number,
  armorType: ArmorTypeEnum,
): number {
  const definition = getArmorDefinition(armorType);
  if (!definition) {
    return Math.floor(tonnage * 16);
  }
  return Math.floor(tonnage * definition.pointsPerTon);
}

export function getArmorCriticalSlots(armorType: ArmorTypeEnum): number {
  const definition = getArmorDefinition(armorType);
  return definition?.criticalSlots ?? 0;
}

/**
 * Calculate armor cost from armor tonnage and type.
 * MegaMek 48fcb2f64: MekCostCalculator.java:144 (armorWeight * armor.getCost());
 * ArmorType.java:369 (10,000 C-Bills/ton for Standard).
 */
export function calculateArmorCost(
  armorPoints: number,
  armorType: ArmorTypeEnum,
): number {
  const definition = getArmorDefinition(armorType);
  const armorWeight = calculateArmorWeight(armorPoints, armorType);
  return armorWeight * 10000 * (definition?.costMultiplier ?? 1);
}
