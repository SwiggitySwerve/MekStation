import {
  getArmorStatusColor,
  getTorsoFrontStatusColor,
  getTorsoRearStatusColor,
} from '@/utils/armor/armorColors';
import { getExpectedArmorCapacity } from '@/utils/armor/armorRatios';

function fillPercent(points: number, capacity: number): number {
  return capacity > 0
    ? Math.min(100, Math.max(0, (points / capacity) * 100))
    : 0;
}

/**
 * How full the front and rear plates of a location are drawn, and their status
 * colours. With a rear plate each face counts against its expected share of
 * the location's maximum.
 */
export function getArmorFaceStatus({
  current,
  maximum,
  rear,
  showRear,
}: {
  current: number;
  maximum: number;
  rear: number;
  showRear: boolean;
}): {
  frontPercent: number;
  rearPercent: number;
  frontColor: string;
  rearColor: string;
} {
  const capacity = showRear
    ? getExpectedArmorCapacity(maximum)
    : { front: maximum, rear: 1 };

  return {
    frontPercent: fillPercent(current, capacity.front),
    rearPercent: fillPercent(rear, capacity.rear),
    frontColor: showRear
      ? getTorsoFrontStatusColor(current, maximum)
      : getArmorStatusColor(current, maximum),
    rearColor: getTorsoRearStatusColor(rear, maximum),
  };
}
