/**
 * The locator's model of the tabletop board. It reads the map's one shared
 * projection (`ITabletopProjection` and `projectMapPoint`), so every point
 * here is a screen-aligned world point before pan and zoom: the same space
 * the main camera's pan and viewBox live in. It never builds a second
 * camera.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';

import type { ITabletopProjection } from '../HexMapDisplay/tabletopProjection';

import { projectMapPoint } from '../HexMapDisplay/projection';
import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import { MINIMAP_BOARD_MARGIN, type IWorldBounds } from './minimapGeometry';

type Point = { readonly x: number; readonly y: number };

export interface ITabletopMinimapFace {
  readonly key: string;
  readonly hex: IHexCoordinate;
  /** Lifted screen centre: `projection.screen(hex)`. */
  readonly centre: Point;
  readonly lifted: boolean;
  /** The raised top face, screen-aligned. */
  readonly top: string;
}

export interface ITabletopMinimapBoard {
  readonly bounds: IWorldBounds;
  /** Every cell's ground footprint: the board's silhouette and wall colour. */
  readonly ground: string;
  /** Every cell's top face, far to near. */
  readonly tops: string;
  /** Cells off ground level, far to near, drawn as their own raised faces. */
  readonly raised: readonly ITabletopMinimapFace[];
}

function cornersAround(centre: Point, rotationStep: number): Point[] {
  const corners: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    corners.push(
      projectMapPoint(
        {
          x: centre.x + HEX_SIZE * Math.cos(angle),
          y: centre.y + HEX_SIZE * Math.sin(angle),
        },
        'tabletop',
        rotationStep,
      ),
    );
  }
  return corners;
}

function polygon(points: readonly Point[]): string {
  return `M${points.map((p) => `${p.x},${p.y}`).join('L')}Z`;
}

function boundsAround(points: readonly Point[]): IWorldBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  minX -= MINIMAP_BOARD_MARGIN;
  minY -= MINIMAP_BOARD_MARGIN;
  maxX += MINIMAP_BOARD_MARGIN;
  maxY += MINIMAP_BOARD_MARGIN;
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function buildTabletopMinimapBoard(
  projection: ITabletopProjection,
  hexes: readonly IHexCoordinate[],
): ITabletopMinimapBoard {
  const step = projection.rotationStep;
  const all: Point[] = [];
  const ground: string[] = [];
  const faces = hexes.map((hex) => {
    const footprint = cornersAround(hexToPixel(hex), step);
    const top = cornersAround(projection.center(hex), step);
    all.push(...footprint, ...top);
    ground.push(polygon(footprint));
    return {
      key: `${hex.q}_${hex.r}`,
      hex,
      centre: projection.screen(hex),
      lifted: projection.lift(hex) !== 0,
      top: polygon(top),
    };
  });
  // Far cells first, so a nearer face overlaps the one behind it.
  const ordered = [...faces].sort(
    (a, b) =>
      a.centre.y +
      projection.lift(a.hex) -
      (b.centre.y + projection.lift(b.hex)),
  );
  return {
    bounds: boundsAround(all),
    ground: ground.join(''),
    tops: ordered.map((face) => face.top).join(''),
    raised: ordered.filter((face) => face.lifted),
  };
}

/**
 * The cell drawn nearest a screen point: compared against each lifted
 * centre, so a click on a raised face picks that face's hex.
 */
export function nearestTabletopHex(
  projection: ITabletopProjection,
  hexes: readonly IHexCoordinate[],
  point: Point,
): IHexCoordinate | null {
  let best: IHexCoordinate | null = null;
  let bestDistance = Infinity;
  for (const hex of hexes) {
    const centre = projection.screen(hex);
    const distance = (centre.x - point.x) ** 2 + (centre.y - point.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = hex;
    }
  }
  return best;
}

/**
 * The host resolves a locator click with `pixelToHex` on a flat world
 * point, so a tabletop click answers the flat centre of the drawn hex.
 */
export function tabletopCenterTarget(
  projection: ITabletopProjection,
  hexes: readonly IHexCoordinate[],
  screenPoint: Point,
): Point {
  const hex = nearestTabletopHex(projection, hexes, screenPoint);
  return hex ? hexToPixel(hex) : screenPoint;
}
