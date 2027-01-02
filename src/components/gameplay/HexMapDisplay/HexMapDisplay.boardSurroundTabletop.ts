/**
 * The land beyond the edge as the Tabletop draws it: tops and earth faces in
 * as few paths as their heights, distances and colours allow, and the cells
 * nearest to the board that carry standing scenery.
 */

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';

import type { IPoint } from './HexMapDisplay.boardSurround';
import type { ITabletopProjection } from './tabletopProjection';

import { shadeTabletopColor } from '../tabletop/tabletopColor';
import {
  buildTabletopWalls,
  EARTH_FACE,
  FACE_LIGHT,
  tabletopHexVertex,
} from '../tabletop/TabletopTile.model';
import { tabletopSurfaceFor } from '../tabletop/TabletopTile.surface';
import {
  distanceBeyond,
  type ILandBeyond,
  type ILandCell,
  landHaze,
  landTone,
} from './HexMapDisplay.boardSurroundLand';
import { rotateMapPoint } from './projection';
import { hexToPixel } from './renderHelpers';
import { projectTabletopVertex } from './tabletopProjection';

/**
 * The members of the tabletop projection the surround reads. The full
 * projection owner (`tabletopProjection.ts`) satisfies this structurally.
 */
export type ITabletopSurroundProjection = Pick<
  ITabletopProjection,
  'rotationStep' | 'levelHeight' | 'lift' | 'offset' | 'upright'
>;

/**
 * What the layer hands the scenery art for one cell of the land; matches the
 * `TabletopScenery` props. The lookup holds only synthetic off-board
 * scenery terrain, never a playable hex.
 */
export interface IBoardSurroundSceneryRequest<
  P extends ITabletopSurroundProjection = ITabletopSurroundProjection,
> {
  readonly hex: IHexCoordinate;
  readonly terrain: IHexTerrain;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly projection: P;
  readonly occupied: false;
  readonly subdued: true;
}

/** Terrain that stands up off the ground and may be drawn as scenery. */
export const TABLETOP_STANDING_TERRAIN: ReadonlySet<TerrainType> = new Set([
  TerrainType.Building,
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.Rough,
  TerrainType.Rubble,
]);

const round = (value: number): number => Math.round(value * 100) / 100 + 0;

export interface ITabletopLandPath {
  readonly d: string;
  readonly fill: string;
}

/** Cells a little larger than their hex, so that no seam shows between them. */
const SEAM = 1.012;

/**
 * The tops and the exposed faces of the land, low ground first, so that high
 * ground covers what lies behind it and never what lies before it. One path
 * for all cells of a height, a distance and a colour.
 */
export function tabletopLandPaths(
  land: ILandBeyond,
  projection: ITabletopSurroundProjection,
): readonly ITabletopLandPath[] {
  const step = projection.rotationStep;
  const project = (x: number, y: number) =>
    projectTabletopVertex(x, y, 0, step);
  const corners = Array.from({ length: 6 }, (_, i) => {
    const { x, y } = tabletopHexVertex(i);
    return project(x * SEAM, y * SEAM);
  });
  const levels = new Map<number, Map<string, string[]>[]>();
  for (const cell of land.cells) {
    const { terrain } = cell;
    const at = hexToPixel(cell);
    const flat = project(at.x, at.y);
    const y = flat.y - projection.lift(cell);
    const shade =
      Math.round(landHaze(distanceBeyond(land.supports, at)) * 24) / 24;
    // Nothing of it would show.
    if (shade === 1) continue;
    const tint = (colour: string) => landTone(colour, land.haze, shade);
    let layers = levels.get(terrain.elevation);
    if (!layers)
      levels.set(terrain.elevation, (layers = [new Map(), new Map()]));
    const put = (layer: number, fill: string, points: readonly IPoint[]) => {
      const d = `M${points.map((p) => `${round(flat.x + p.x)},${round(y + p.y)}`).join('L')}Z`;
      const same = layers[layer].get(fill);
      if (same) same.push(d);
      else layers[layer].set(fill, [d]);
    };
    for (const { facing, points } of buildTabletopWalls({
      hex: cell,
      rotationStep: step,
      project,
      liftOf: projection.lift,
    }))
      put(0, tint(shadeTabletopColor(EARTH_FACE, FACE_LIGHT[facing])), points);
    put(1, tint(tabletopSurfaceFor({ q: 0, r: 0 }, terrain).fill), corners);
  }
  return [...levels]
    .sort(([a], [b]) => a - b)
    .flatMap(([, layers]) =>
      layers.flatMap((paths) =>
        [...paths].map(([fill, ds]) => ({ fill, d: ds.join('') })),
      ),
    );
}

/** Rings of the land that carry standing scenery. */
const SCENERY_RINGS = 4;

/** Cells with standing scenery, far to near. */
export function tabletopLandScenery(
  land: ILandBeyond,
  projection: ITabletopSurroundProjection,
): readonly ILandCell[] {
  return land.cells
    .filter(
      ({ ring, terrain }) =>
        ring <= SCENERY_RINGS &&
        terrain.features.some((f) => TABLETOP_STANDING_TERRAIN.has(f.type)),
    )
    .map((cell) => ({
      cell,
      depth: rotateMapPoint(hexToPixel(cell), projection.rotationStep).y,
    }))
    .sort((a, b) => a.depth - b.depth)
    .map(({ cell }) => cell);
}
