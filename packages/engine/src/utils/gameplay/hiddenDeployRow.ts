import { DEFAULT_SENSOR_RANGE } from './visibility';

/**
 * How far from the middle row the sides start when they may not see each
 * other: one row in from the map edge, or on the edge where one in would leave
 * them in sensor range. A map of radius 5 or less cannot keep them apart.
 */
export function hiddenDeployRow(mapRadius: number): number {
  const apart = 2 * (mapRadius - 1) > DEFAULT_SENSOR_RANGE;
  return apart ? mapRadius - 1 : Math.max(1, mapRadius);
}
