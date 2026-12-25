import type {
  IHexCoordinate,
  IHexGrid,
  IPhysicalDisplacement,
} from '@/types/gameplay';
import type { IFallDrop } from '@/types/gameplay/GameSessionStateTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { waterDepthAtPosition } from '@/utils/gameplay/waterDepth';

import {
  hasTerrainFeature,
  terrainAt,
  terrainFeaturesFromTag,
  terrainLevelFromFeatures,
} from './terrainFeatureQueries';

/**
 * The water a unit falls into in this hex. Ice holds the unit above it
 * (MegaMek 48fcb2f64 TWGameManager.java:24855).
 */
export function fallWaterDepth(
  grid: IHexGrid,
  position: IHexCoordinate,
): number {
  const features = terrainFeaturesFromTag(terrainAt(grid, position));
  return hasTerrainFeature(features, TerrainType.Ice)
    ? 0
    : waterDepthAtPosition(grid, position);
}

/** How far below the surface a unit in this hex stands; a bridge holds it up. */
export function depthUnderSurface(
  grid: IHexGrid,
  position: IHexCoordinate,
): number {
  const features = terrainFeaturesFromTag(terrainAt(grid, position));
  return hasTerrainFeature(features, TerrainType.Bridge)
    ? 0
    : fallWaterDepth(grid, position);
}

/** The level a unit stands on: the bottom of the water, or a bridge over it. */
export function footing(
  grid: IHexGrid,
  coord: IHexCoordinate,
  elevation: number,
): number {
  return elevation - depthUnderSurface(grid, coord);
}

/**
 * The drop for a unit that falls while walking from one hex to the next. It
 * lands in the lower hex, and falls the difference between the two hexes,
 * each measured to the bottom of its water
 * (MegaMek 48fcb2f64 TWGameManager.doEntityFallsInto, L9554-9592). Undefined
 * when the fall is no different from one on dry level ground.
 */
export function fallDropBetween(
  grid: IHexGrid,
  from: IHexCoordinate | undefined,
  to: IHexCoordinate | undefined,
): IFallDrop | undefined {
  const source = from && grid.hexes.get(coordToKey(from));
  const destination = to && grid.hexes.get(coordToKey(to));
  if (!source || !destination) return undefined;

  const footing = (hex: typeof source): number =>
    hex.elevation - fallWaterDepth(grid, hex.coord);
  const landing =
    source.elevation < destination.elevation ? source : destination;
  const height = Math.abs(footing(source) - footing(destination));
  const waterDepth = fallWaterDepth(grid, landing.coord);
  return height > 0 || waterDepth > 0 ? { height, waterDepth } : undefined;
}

/**
 * The drop for a unit pushed off a ledge. A drop of one level or less is
 * undefined: the unit steps down and keeps its footing. A building's roof
 * catches it (MegaMek 48fcb2f64 TWGameManager.doEntityDisplacement, L9732-9750,
 * and L9577).
 */
export function displacementFallDrop(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
): IFallDrop | undefined {
  const source = grid.hexes.get(coordToKey(from));
  const destination = grid.hexes.get(coordToKey(to));
  if (!source || !destination) return undefined;
  const standing = source.elevation - fallWaterDepth(grid, from);
  const roof =
    terrainLevelFromFeatures(
      terrainFeaturesFromTag(destination.terrain),
      TerrainType.Building,
    ) ?? 0;
  if (standing - destination.elevation - roof <= 1) return undefined;
  const drop = fallDropBetween(grid, from, to);
  return drop && roof > 0
    ? { ...drop, height: (drop.height ?? 0) - roof }
    : drop;
}

/** The drop of a shove that ends in a fall, two levels or more. */
export function shoveDrop(
  { from, reason, to, unitId }: IPhysicalDisplacement,
  attackerId: string,
  grid: IHexGrid,
): IFallDrop | undefined {
  const shoved = unitId !== attackerId || reason === 'charge_miss';
  if (!shoved || reason === 'break-grapple' || reason === 'domino_step_out')
    return undefined;
  return displacementFallDrop(grid, from, to);
}
