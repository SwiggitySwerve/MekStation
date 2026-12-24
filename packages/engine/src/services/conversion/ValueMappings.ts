/**
 * Value Mappings for Unit Conversion
 *
 * Maps heat sink names from MegaMekLab formats to the typed enum.
 */

import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { TechBase } from '@/types/enums/TechBase';

// Compatibility facade; native BLK header rules belong to the common boundary.
export { isClanSourceChassis } from '@/services/units/handlers/unitHandlerShared';

// ============================================================================
// HEAT SINK TYPE MAPPINGS
// ============================================================================

/**
 * Map source heat sink type string to HeatSinkType enum
 */
const HEAT_SINK_TYPE_MAP: Record<string, HeatSinkType> = {
  // Single
  Single: HeatSinkType.SINGLE,
  'Single Heat Sink': HeatSinkType.SINGLE,

  // Double - IS
  Double: HeatSinkType.DOUBLE_IS,
  'Double Heat Sink': HeatSinkType.DOUBLE_IS,
  'Double (IS)': HeatSinkType.DOUBLE_IS,
  'IS Double': HeatSinkType.DOUBLE_IS,

  // Double - Clan
  'Double (Clan)': HeatSinkType.DOUBLE_CLAN,
  'Clan Double': HeatSinkType.DOUBLE_CLAN,
  'Clan Double Heat Sink': HeatSinkType.DOUBLE_CLAN,

  // Compact
  Compact: HeatSinkType.COMPACT,
  'Compact Heat Sink': HeatSinkType.COMPACT,

  // Laser
  Laser: HeatSinkType.LASER,
  'Laser Heat Sink': HeatSinkType.LASER,
};

export function mapHeatSinkType(
  source: string,
  techBase?: TechBase,
): HeatSinkType {
  const normalized = source.trim();

  // Direct match
  if (HEAT_SINK_TYPE_MAP[normalized]) {
    return HEAT_SINK_TYPE_MAP[normalized];
  }

  // Fuzzy matching
  const lowerSource = normalized.toLowerCase();

  if (lowerSource.includes('laser')) {
    return HeatSinkType.LASER;
  }

  if (lowerSource.includes('compact')) {
    return HeatSinkType.COMPACT;
  }

  if (lowerSource.includes('double')) {
    if (lowerSource.includes('clan') || techBase === TechBase.CLAN) {
      return HeatSinkType.DOUBLE_CLAN;
    }
    return HeatSinkType.DOUBLE_IS;
  }

  return HeatSinkType.SINGLE;
}
