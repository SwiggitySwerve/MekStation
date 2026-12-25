/**
 * Gyro Calculations
 *
 * Functions for calculating gyro weight and slots.
 */

import { GyroType, getGyroDefinition } from '../../types/construction/GyroType';
import { ceilToHalfTon } from '../physical/weightUtils';

/**
 * Calculate gyro weight from engine rating and gyro type
 *
 * Base weight = ceil(engineRating / 100)
 * Final weight = base × multiplier, rounded to 0.5 tons
 *
 * @param engineRating - Engine rating
 * @param gyroType - Type of gyro
 * @returns Gyro weight in tons
 */
export function calculateGyroWeight(
  engineRating: number,
  gyroType: GyroType,
): number {
  if (engineRating <= 0) {
    return 0;
  }

  const baseWeight = Math.ceil(engineRating / 100);
  const definition = getGyroDefinition(gyroType);

  if (!definition) {
    return baseWeight;
  }

  return ceilToHalfTon(baseWeight * definition.weightMultiplier);
}

/**
 * Get critical slots required for gyro
 *
 * @param gyroType - Type of gyro
 * @returns Number of critical slots
 */
export function getGyroCriticalSlots(gyroType: GyroType): number {
  const definition = getGyroDefinition(gyroType);
  return definition?.criticalSlots ?? 4;
}
