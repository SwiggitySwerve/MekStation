/**
 * Projection of a regular, convex axial board and its raised faces. All
 * measurements are in SVG world units before pan and zoom. Only the visible
 * ground elevation enters this calculation. A rooftop is scenery.
 */
import type {
  IHexCoordinate,
  IHexTerrain,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { groundWithLand, landBeyond } from './HexMapDisplay.boardSurroundLand';
import {
  projectMapPoint,
  rotateMapPoint,
  standsOnPoint,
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
  /** The board's ground and the land past its edge, as a tile is drawn on. */
  readonly groundLookup: () => ReadonlyMap<string, IHexTerrain>;
  /** The lowest y on a hex's middle line that the ground in front leaves clear. */
  readonly baseClearance: (hex: IHexCoordinate) => number;
  /** The same for each half, right and left, of a hex that stands on a point. */
  readonly halfClearances: (
    hex: IHexCoordinate,
  ) => readonly [right: number, left: number] | null;
}

// Keep a level step visible on gradual hills even when the board spans
// many elevations. Across a steep cliff, preserve the neighbouring centre
// and a margin. At native scale the projected apothem is 26.33. A maximum
// adjacent rise of 22 leaves 4.33 units. Along a column n steps multiply
// both spacing and maximum rise by n. Other columns miss the centre in x.
const LEVEL_RISE = 12;
const MAX_ADJACENT_RISE = 22;

/**
 * The cells that lie next toward the viewer: the one in this screen column or,
 * of a hex on its point, the two below, the right one first.
 */
export function tabletopFrontNeighbours(
  hex: IHexCoordinate,
  rotationStep: MapIsometricRotationStep,
): readonly IHexCoordinate[] {
  const around = hexNeighbors(hex);
  const first = Math.floor(9 - rotationStep);
  return standsOnPoint(rotationStep)
    ? [around[first % 6], around[(first + 1) % 6]]
    : [around[first % 6]];
}

/** How steeply the front edges rise from the lowest corner of a hex on its
 * point, on the screen. */
export const POINT_EDGE_SLOPE = TABLETOP_DEPTH / Math.sqrt(3);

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
  // Include empty ground. The land past the edge never scales the board.
  const elevations = new Map(
    hexes.map((hex) => {
      const key = coordToKey(hex);
      return [key, terrainLookup.get(key)?.elevation ?? 0] as const;
    }),
  );
  // Asked for at the edge only: a surface without one needs no land.
  const beyond = (key: string) =>
    landBeyond(hexes, terrainLookup).terrain.get(key)?.elevation;
  const level = (hex: IHexCoordinate) => {
    const key = coordToKey(hex);
    return elevations.get(key) ?? beyond(key) ?? 0;
  };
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
  const onPoint = standsOnPoint(rotationStep);
  /** How far each cell in front rises over a hex; a lower one covers nothing. */
  const frontRises = (hex: IHexCoordinate): readonly number[] =>
    tabletopFrontNeighbours(hex, rotationStep).map((front) =>
      elevations.has(coordToKey(front))
        ? Math.max(0, lift(front) - lift(hex))
        : 0,
    );
  const baseClearance = (hex: IHexCoordinate): number => {
    const rises = frontRises(hex);
    return onPoint
      ? TABLETOP_DEPTH * HEX_SIZE - Math.max(...rises)
      : (TABLETOP_DEPTH * HEX_HEIGHT) / 2 - rises[0];
  };
  const halfClearances: ITabletopProjection['halfClearances'] = (hex) => {
    if (!onPoint) return null;
    const [right, left] = frontRises(hex);
    return [
      TABLETOP_DEPTH * HEX_SIZE - right,
      TABLETOP_DEPTH * HEX_SIZE - left,
    ];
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
    groundLookup: () => groundWithLand(hexes, terrainLookup),
    baseClearance,
    halfClearances,
  };
}
