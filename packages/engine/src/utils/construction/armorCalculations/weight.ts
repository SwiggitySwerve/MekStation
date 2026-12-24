import {
  type ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';

import { ceilComponentTons, isValidWeight } from '../../physical/weightUtils';

/**
 * Compute uniform armor tonnage using `RoundWeight.standard` (`Entity.java:13160-13162`,
 * `RoundWeight.java:56,62-68,119-121` at MegaMek `48fcb2f64`).
 */
export function calculateArmorWeight(
  armorPoints: number,
  armorType: ArmorTypeEnum,
  increment: 'kilogram' | 'half-ton' = 'half-ton',
): number {
  if (!isValidWeight(armorPoints)) {
    return Number.NaN;
  }
  if (armorPoints === 0) {
    return 0;
  }
  const pointsPerTon = getArmorDefinition(armorType)?.pointsPerTon ?? 16;
  return ceilComponentTons(armorPoints / pointsPerTon, increment);
}

export function calculateArmorPoints(
  tonnage: number,
  armorType: ArmorTypeEnum,
): number {
  if (!isValidWeight(tonnage)) {
    return Number.NaN;
  }
  const pointsPerTon = getArmorDefinition(armorType)?.pointsPerTon ?? 16;
  return Math.floor(tonnage * pointsPerTon);
}

export function getArmorCriticalSlots(armorType: ArmorTypeEnum): number {
  const definition = getArmorDefinition(armorType);
  return definition?.criticalSlots ?? 0;
}
