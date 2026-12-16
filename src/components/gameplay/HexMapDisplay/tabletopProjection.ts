/**
 * Projection of a regular, convex axial board and its raised faces. All
 * measurements are in SVG world units before pan and zoom. Only the visible
 * ground elevation enters this calculation. A rooftop is scenery.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type {
  IHexCoordinate,
  IHexTerrain,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_HEIGHT } from '@/constants/hexMap';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  projectMapPoint,
  rotateMapPoint,
  TABLETOP_DEPTH,
  TABLETOP_VERTICAL,
} from './projection';
import { hexToPixel } from './renderHelpers';

type Point = ReturnType<typeof hexToPixel>;

export interface ITabletopSurface {
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
}

export interface ITabletopProjection {
  readonly rotationStep: MapIsometricRotationStep;
  readonly levelHeight: number;
  /** Cancels the linear part of the parent transform at a local origin. */
  readonly upright: string;
  readonly lift: (hex: IHexCoordinate) => number;
  readonly offset: (hex: IHexCoordinate) => Point;
  readonly center: (hex: IHexCoordinate) => Point;
  readonly screen: (hex: IHexCoordinate) => Point;
  readonly contains: (hex: IHexCoordinate) => boolean;
  readonly baseClearance: (hex: IHexCoordinate) => number;
}

// Keep a level step visible on gradual hills even when the board spans
// many elevations. Across a steep cliff, preserve the neighbouring centre
// and a margin. At native scale the projected apothem is 26.33. A maximum
// adjacent rise of 22 leaves 4.33 units. Along a column n steps multiply
// both spacing and maximum rise by n. Other columns miss the centre in x.
const LEVEL_RISE = 12;
const MAX_ADJACENT_RISE = 22;

/** The next cell in this screen column, toward the viewer. */
export function tabletopFrontNeighbour(
  hex: IHexCoordinate,
  rotationStep: MapIsometricRotationStep,
): IHexCoordinate {
  return hexNeighbors(hex)[(9 - rotationStep) % 6];
}

export function projectTabletopVertex(
  x: number,
  y: number,
  height: number,
  rotationSteps: number,
): Point {
  const ground = projectMapPoint({ x, y }, 'tabletop', rotationSteps);
  return { x: ground.x, y: ground.y - height * TABLETOP_VERTICAL };
}

/** Clockwise from screen up. Account for foreshortening after rotation. */
export function tabletopHeadingDegrees(
  facing: number,
  rotationStep: number,
): number {
  const { x, y } = projectTabletopVertex(0, -1, 0, rotationStep + facing);
  return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
}

export function createTabletopProjection(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
  rotationStep: MapIsometricRotationStep,
): ITabletopProjection {
  // Include empty ground but exclude all synthetic surround tiles.
  const elevations = new Map(
    hexes.map((hex) => {
      const key = coordToKey(hex);
      return [key, terrainLookup.get(key)?.elevation ?? 0] as const;
    }),
  );
  const level = (hex: IHexCoordinate) => elevations.get(coordToKey(hex)) ?? 0;
  let maxDifference = 1;
  for (const hex of hexes) {
    const here = level(hex);
    // Opposite edges are covered by the other endpoint.
    for (const neighbour of hexNeighbors(hex).slice(0, 3)) {
      const adjacent = elevations.get(coordToKey(neighbour));
      if (adjacent !== undefined)
        maxDifference = Math.max(maxDifference, Math.abs(here - adjacent));
    }
  }
  const levelHeight = Math.min(LEVEL_RISE, MAX_ADJACENT_RISE / maxDifference);
  const lift = (hex: IHexCoordinate) => level(hex) * levelHeight;
  const { x: dx, y: dy } = rotateMapPoint(
    { x: 0, y: -1 / TABLETOP_DEPTH },
    -rotationStep,
  );
  const offset = (hex: IHexCoordinate): Point => {
    const rise = lift(hex);
    return { x: rise * dx, y: rise * dy };
  };
  const center = (hex: IHexCoordinate): Point => {
    const p = hexToPixel(hex);
    const delta = offset(hex);
    return { x: p.x + delta.x, y: p.y + delta.y };
  };
  const screen = (hex: IHexCoordinate) =>
    projectMapPoint(center(hex), 'tabletop', rotationStep);
  const baseClearance = (hex: IHexCoordinate): number => {
    const front = tabletopFrontNeighbour(hex, rotationStep);
    const rise = elevations.has(coordToKey(front))
      ? Math.max(0, lift(front) - lift(hex))
      : 0;
    return (TABLETOP_DEPTH * HEX_HEIGHT) / 2 - rise;
  };
  return {
    rotationStep,
    levelHeight,
    upright: `rotate(${-60 * rotationStep}) scale(1 ${1 / TABLETOP_DEPTH})`,
    lift,
    offset,
    center,
    screen,
    contains: (hex) => elevations.has(coordToKey(hex)),
    baseClearance,
  };
}
