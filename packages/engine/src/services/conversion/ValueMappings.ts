/**
 * Value Mappings for Unit Conversion
 *
 * Maps heat sink names from MegaMekLab formats to the typed enum.
 */

import { HeatSinkType } from '@/types/construction/HeatSinkType';

// Compatibility facade; native BLK header rules belong to the common boundary.
export { isClanSourceChassis } from '@/services/units/handlers/unitHandlerShared';

/**
 * Map a source heat sink name to the HeatSinkType enum by its keywords; a name
 * with none of them is a single sink.
 */
export function mapHeatSinkType(source: string): HeatSinkType {
  const lowerSource = source.trim().toLowerCase();

  if (lowerSource.includes('laser')) {
    return HeatSinkType.LASER;
  }

  if (lowerSource.includes('compact')) {
    return HeatSinkType.COMPACT;
  }

  if (lowerSource.includes('double')) {
    if (lowerSource.includes('clan')) {
      return HeatSinkType.DOUBLE_CLAN;
    }
    return HeatSinkType.DOUBLE_IS;
  }

  return HeatSinkType.SINGLE;
}
