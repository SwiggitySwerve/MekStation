/**
 * Space Station Unit Handler - Helper Functions
 *
 * Extracted helper methods for parsing and data transformation.
 */

import { SpaceStationType } from './SpaceStationUnitHandler.types';
import { getRawTagString } from './unitHandlerShared';

/**
 * Parse station type from raw tags
 */
export function parseStationType(
  rawTags: Record<string, string | string[]>,
): SpaceStationType {
  const typeStr = getRawTagString(rawTags, 'stationtype')?.toLowerCase() || '';

  if (typeStr.includes('shipyard')) return SpaceStationType.SHIPYARD;
  if (typeStr.includes('recharge')) return SpaceStationType.RECHARGE_STATION;
  if (typeStr.includes('habitat')) return SpaceStationType.HABITAT;
  if (typeStr.includes('military') || typeStr.includes('defense'))
    return SpaceStationType.MILITARY;
  if (typeStr.includes('deep')) return SpaceStationType.DEEP_SPACE;

  return SpaceStationType.ORBITAL;
}
