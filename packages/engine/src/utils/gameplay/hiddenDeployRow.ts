import { DEFAULT_SENSOR_RANGE } from './visibility';

/**
 * How far from the middle the sides start when they may not see each other:
 * one hex in from the map edge, or on the edge where one in would leave them in
 * sensor range. Two sides stand on opposite rows, more of them evenly on a
 * ring. A small map cannot keep them apart.
 */
export function hiddenDeployRow(mapRadius: number, sides = 2): number {
  // Neighbours on a ring are a share of its 6 x radius hexes apart.
  const between = Math.min(2, 6 / sides) * (mapRadius - 1);
  return Math.floor(between) > DEFAULT_SENSOR_RANGE
    ? mapRadius - 1
    : Math.max(1, mapRadius);
}
