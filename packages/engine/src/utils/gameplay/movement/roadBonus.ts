/**
 * The road bonus: 1 MP for a move that keeps to pavement and road from the hex
 * it starts in (MegaMek 48fcb2f64 MoveStep.java:1121-1142, 2307-2328).
 */
import type {
  IHexCoordinate,
  IHexGrid,
  MovementTravelMode,
} from '@/types/gameplay';

import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { coordToKey } from '../hexMath';
import { getPavementRoadBonusMP } from './calculations';
import { isPavementRoadBonusSurfaceFeature } from './terrainRules';

export function hexHasPavementRoadBonusSurface(
  grid: IHexGrid,
  coord: IHexCoordinate,
  movementType: MovementTravelMode,
): boolean {
  const hex = grid.hexes.get(coordToKey(coord));
  if (!hex) return false;
  return terrainFeaturesFromString(hex.terrain).some((feature) =>
    isPavementRoadBonusSurfaceFeature(feature, movementType),
  );
}

/** Every hex of `path`, its start included, has a surface for the bonus. */
export function keepsToPavementOrRoad(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementMode: MovementTravelMode,
): boolean {
  return path.every((hex) =>
    hexHasPavementRoadBonusSurface(grid, hex, movementMode),
  );
}

/**
 * The MP gained on `path`, which includes the hex the move starts in. Give the
 * start alone for what a move from there may gain.
 */
export function roadBonusOn(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementMode: MovementTravelMode,
  context: Parameters<typeof getPavementRoadBonusMP>[1],
): number {
  return keepsToPavementOrRoad(grid, path, movementMode)
    ? getPavementRoadBonusMP(movementMode, context)
    : 0;
}
