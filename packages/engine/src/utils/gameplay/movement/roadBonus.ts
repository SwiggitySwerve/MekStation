/**
 * The road bonus: 1 MP for a move that keeps to pavement and road from the hex
 * it starts in (MegaMek 48fcb2f64 MoveStep.java:1121-1142, 2307-2328).
 *
 * A vehicle earns it for the turn with its first step. One that did not gets
 * none when it moves on after a mine or a sideslip, on whatever road it stands
 * (:1138-1142).
 */
import type {
  IHexCoordinate,
  IHexGrid,
  MovementTravelMode,
} from '@/types/gameplay';

import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { coordToKey } from '../hexMath';
import { getPavementRoadBonusMP } from './calculations';
import { isPavementSurfaceFeature } from './terrainRules';

export function hexHasPavementRoadBonusSurface(
  grid: IHexGrid,
  coord: IHexCoordinate,
): boolean {
  const hex = grid.hexes.get(coordToKey(coord));
  if (!hex) return false;
  return terrainFeaturesFromString(hex.terrain).some((feature) =>
    isPavementSurfaceFeature(feature),
  );
}

/** Every hex of `path`, its start included, is paved, a paved road or a bridge. */
export function keepsToPavementOrRoad(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
): boolean {
  return path.every((hex) => hexHasPavementRoadBonusSurface(grid, hex));
}

/**
 * Whether the turn's first order earned the bonus: it began on the road and its
 * first step, into a hex or a turn on the spot, left it there (:2291-2312). It
 * stays earned when the vehicle leaves the road later.
 */
export function earnsRoadBonus(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  turnsFirst: boolean,
): boolean {
  return keepsToPavementOrRoad(grid, path.slice(0, turnsFirst ? 1 : 2));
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
  return keepsToPavementOrRoad(grid, path)
    ? getPavementRoadBonusMP(movementMode, context)
    : 0;
}
