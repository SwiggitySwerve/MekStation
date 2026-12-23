/**
 * Calculation Service Utilities
 *
 * Helper functions for type checking and string normalization.
 */

import { HeatSinkType } from '@/types/construction/HeatSinkType';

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
 * Normalize BV type string
 */
export function normalizeBVType(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '-');
}
