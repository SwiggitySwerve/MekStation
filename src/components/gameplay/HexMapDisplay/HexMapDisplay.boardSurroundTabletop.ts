/**
 * Tabletop board surround model: the softly lit landscape around the
 * elevated play field on the tabletop camera.
 *
 * Pure presentation, like the flat surround it extends. Near cells continue
 * the board's ground in muted, lighter tones; a sparse, low selection of
 * standing terrain (low buildings, woods, rough) is offered to the scenery
 * art on synthetic off-board cells, never on a playable hex. Standing
 * decoration on the first ring never rises above the adjacent playable
 * edge, so the perimeter the tile art draws stays readable. Pits fill the
 * footprint a lowered (or raised) hex leaves behind so the field never
 * shows a hole. Variation is seeded from coordinates.
 */

import type {
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { ITabletopProjection } from './tabletopProjection';

import {
  mixTabletopColor,
  tabletopChannels,
  tabletopHex,
} from '../tabletop/tabletopColor';
import {
  BOARD_SURROUND_RING_COUNT,
  boardMix,
  boardSurroundCells,
  boardSurroundShade,
  hash01,
  type IBoardSurroundArt,
  type IBoardSurroundShade,
  type IPoint,
  type IStackArt,
  NON_CONTINUING_TERRAIN,
  stackArtFor,
} from './HexMapDisplay.boardSurround';
import { rotateMapPoint } from './projection';
import { hexToPixel } from './renderHelpers';

/**
 * The members of the tabletop projection the surround reads. The full
 * projection owner (`tabletopProjection.ts`) satisfies this structurally.
 */
export type ITabletopSurroundProjection = Pick<
  ITabletopProjection,
  'rotationStep' | 'levelHeight' | 'lift' | 'offset'
>;

/**
 * What the layer hands the scenery art for one apron cell; matches the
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

/** Tallest standing decoration beyond the first ring, in levels. */
const APRON_MAX_LEVEL = 2;
/** Share of building-sourced cells that keep a (low) building. */
const BUILDING_KEEP_CHANCE = 0.45;
/** Share of other standing cells that keep their props. */
const PROP_KEEP_CHANCE = 0.7;

/** Lighter, quieter ground tone the near field leans toward. */
const NEAR_HAZE = '#c4c2a6';
/** Darker tone the far field leans toward; also its seamless backdrop. */
const FAR_HAZE = '#2d3329';

export const TABLETOP_PIT_FILLS = {
  lowered: '#3a3a2e',
  raised: '#4a4737',
} as const;

export interface ITabletopApronScenery {
  /** Synthetic terrain for this off-board cell; standing features only. */
  readonly features: readonly ITerrainFeature[];
}

export interface ITabletopApronCell extends IHexCoordinate {
  readonly x: number;
  readonly y: number;
  /** 1 for cells touching the board, increasing outward. */
  readonly ring: number;
  /** Muted ground fill. */
  readonly fill: string;
  readonly variant: number;
  /** Visual key this cell continues (`secondary ?? base`). */
  readonly continues: string | null;
  /** Signed screen lift of the ground (ring 1 sinks with lowered edges). */
  readonly groundLift: number;
  /** Local delta matching `groundLift`, in the projection's frame. */
  readonly offset: IPoint;
  readonly scenery: ITabletopApronScenery | null;
}

// -----------------------------------------------------------------------------
// Near apron
// -----------------------------------------------------------------------------

/**
 * Water is the darkest ground art; a seeded pick of it on land reads as a
 * hole in the faded field, so water only continues from a water edge.
 */
function isWaterArt(art: IStackArt): boolean {
  return art.base === 'shallow-water' || art.base === 'deep-water';
}

function boardNeighbors(
  hex: IHexCoordinate,
  board: ReadonlySet<string>,
): IHexCoordinate[] {
  return hexNeighbors(hex).filter((n) => board.has(coordToKey(n)));
}

interface IGround {
  readonly lift: number;
  readonly offset: IPoint;
  /** Tallest standing decoration allowed here, in levels. */
  readonly cap: number;
}

const FLAT_GROUND: IGround = {
  lift: 0,
  offset: { x: 0, y: 0 },
  cap: APRON_MAX_LEVEL,
};

/**
 * Ring 1 sinks with its lowest playable neighbour (so a lowered edge never
 * looks over a ledge into a void) and caps standing props at the height of
 * its lowest neighbour above that ground.
 */
function ringOneGround(
  hex: IHexCoordinate,
  board: ReadonlySet<string>,
  projection: ITabletopSurroundProjection,
): IGround {
  const neighbors = boardNeighbors(hex, board);
  if (neighbors.length === 0) return FLAT_GROUND;
  const lifts = neighbors.map((n) => projection.lift(n));
  const lowest = Math.min(...lifts);
  const lift = Math.min(0, lowest);
  const level = Math.max(projection.levelHeight, 1e-6);
  const cap = Math.min(
    APRON_MAX_LEVEL,
    Math.floor((lowest - lift) / level + 1e-6),
  );
  if (lift === 0) return { lift: 0, offset: { x: 0, y: 0 }, cap };
  const deepest = neighbors[lifts.indexOf(lowest)];
  const base = projection.offset(deepest);
  const ratio = lift / lowest;
  return { lift, offset: { x: base.x * ratio, y: base.y * ratio }, cap };
}

function standingFeatures(
  terrain: IHexTerrain | undefined,
): readonly ITerrainFeature[] {
  return (terrain?.features ?? []).filter(
    (feature) =>
      TABLETOP_STANDING_TERRAIN.has(feature.type) &&
      !NON_CONTINUING_TERRAIN.has(feature.type),
  );
}

function sceneryFor(
  hex: IHexCoordinate,
  source: IHexTerrain | undefined,
  cap: number,
  buildings: ReadonlySet<string>,
): ITabletopApronScenery | null {
  if (cap < 1) return null;
  const standing = standingFeatures(source);
  if (standing.length === 0) return null;
  const isBuilding = standing.some((f) => f.type === TerrainType.Building);
  if (isBuilding) {
    if (hash01(hex.q, hex.r, 23) >= BUILDING_KEEP_CHANCE) return null;
    if (hexNeighbors(hex).some((n) => buildings.has(coordToKey(n)))) {
      return null;
    }
    const level = Math.min(cap, hash01(hex.q, hex.r, 29) < 0.5 ? 1 : 2);
    return { features: [{ type: TerrainType.Building, level }] };
  }
  if (hash01(hex.q, hex.r, 31) >= PROP_KEEP_CHANCE) return null;
  return {
    features: standing.map((f) => ({
      type: f.type,
      level: Math.max(1, Math.min(cap, f.level)),
    })),
  };
}

/**
 * Near-field apron cells in far-to-near paint order for the projection's
 * heading. Never includes a board hex; standing props are sparse and low.
 */
export function tabletopApronCells(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
  projection: ITabletopSurroundProjection,
): readonly ITabletopApronCell[] {
  const board = new Set(hexes.map(coordToKey));
  const buildings = new Set<string>();
  const cells: ITabletopApronCell[] = [];
  for (const cell of boardSurroundCells(hexes, terrainLookup)) {
    const ground =
      cell.ring === 1 ? ringOneGround(cell, board, projection) : FLAT_GROUND;
    const scenery = sceneryFor(
      cell,
      terrainLookup.get(coordToKey(cell.source)),
      ground.lift === 0 ? ground.cap : 0,
      buildings,
    );
    if (scenery?.features.some((f) => f.type === TerrainType.Building)) {
      buildings.add(coordToKey(cell));
    }
    const continued = stackArtFor(terrainLookup.get(coordToKey(cell.source)));
    const art = isWaterArt(cell) && !isWaterArt(continued) ? continued : cell;
    // Fade to the far field one ring at a time to avoid an abrupt second rim.
    const tone = 0.3 + 0.04 * (cell.variant % 2);
    const distance = cell.ring / BOARD_SURROUND_RING_COUNT;
    const near = mixTabletopColor(art.fill, NEAR_HAZE, tone);
    cells.push({
      q: cell.q,
      r: cell.r,
      x: cell.x,
      y: cell.y,
      ring: cell.ring,
      fill: mixTabletopColor(near, FAR_HAZE, 0.56 * distance),
      variant: cell.variant,
      continues: art.secondary ?? art.base,
      groundLift: ground.lift,
      offset: ground.offset,
      scenery,
    });
  }
  const step = projection.rotationStep;
  return cells
    .map((cell, index) => ({
      cell,
      index,
      depth: rotateMapPoint(cell, step).y,
    }))
    .sort((a, b) => a.depth - b.depth || a.index - b.index)
    .map(({ cell }) => cell);
}

// -----------------------------------------------------------------------------
// Pits under lifted terrain
// -----------------------------------------------------------------------------

function hexCorners(center: IPoint): IPoint[] {
  return Array.from({ length: 6 }, (_, i) => ({
    x: center.x + HEX_SIZE * Math.cos((Math.PI / 3) * i),
    y: center.y + HEX_SIZE * Math.sin((Math.PI / 3) * i),
  }));
}

function convexHull(points: readonly IPoint[]): IPoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: IPoint, a: IPoint, b: IPoint): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: readonly IPoint[]): IPoint[] => {
    const out: IPoint[] = [];
    for (const p of list) {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2], out[out.length - 1], p) <= 0
      ) {
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

function round(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}

/**
 * Paths covering the footprint each lifted board hex sweeps from its flat
 * place to its drawn top, split by direction. Painted under the board, so
 * tile tops and walls cover them and only would-be holes show.
 */
export function tabletopBoardPits(
  hexes: readonly IHexCoordinate[],
  projection: ITabletopSurroundProjection,
): { readonly raised: string; readonly lowered: string } {
  const raised: string[] = [];
  const lowered: string[] = [];
  for (const hex of hexes) {
    const lift = projection.lift(hex);
    if (lift === 0) continue;
    const center = hexToPixel(hex);
    const delta = projection.offset(hex);
    const corners = hexCorners(center);
    const hull = convexHull([
      ...corners,
      ...corners.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
    ]);
    const d = `M${hull.map((p) => `${round(p.x)},${round(p.y)}`).join('L')}Z`;
    (lift < 0 ? lowered : raised).push(d);
  }
  return { raised: raised.join(' '), lowered: lowered.join(' ') };
}

// -----------------------------------------------------------------------------
// Far field
// -----------------------------------------------------------------------------

const FAR_TILE_COLUMNS = 12;
const FAR_TILE_ROWS = 6;
const FAR_PALETTE_SIZE = 4;

export interface ITabletopFarTile {
  readonly width: number;
  readonly height: number;
  /** Flat, seamless ground under the pattern. */
  readonly backdrop: string;
  readonly cells: readonly IBoardSurroundArt[];
}

/**
 * A low-contrast repeat of ground tones only: no roofs or canopies to
 * repeat, no dark water, and every tone sits close to the backdrop so tile
 * seams vanish.
 */
export function tabletopFarTile(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): ITabletopFarTile {
  const board = boardMix(hexes, terrainLookup);
  const land = board.filter((e) => !isWaterArt(e.art));
  const mix = [...(land.length > 0 ? land : board)]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, FAR_PALETTE_SIZE);
  const total = mix.reduce((sum, e) => sum + e.weight, 0);
  const average = mix.reduce(
    (acc, e) => {
      const c = tabletopChannels(e.art.fill);
      return acc.map((v, i) => v + (c[i] * e.weight) / total);
    },
    [0, 0, 0],
  );
  const mean = tabletopHex(average);
  const backdrop = mixTabletopColor(mean, FAR_HAZE, 0.62);
  const width = FAR_TILE_COLUMNS * 1.5 * HEX_SIZE;
  const height = FAR_TILE_ROWS * HEX_HEIGHT;
  const cells: IBoardSurroundArt[] = [];
  for (let column = 0; column < FAR_TILE_COLUMNS; column += 1) {
    for (let row = 0; row < FAR_TILE_ROWS; row += 1) {
      let roll = hash01(column, row, 37) * total;
      const entry = mix.find((e) => (roll -= e.weight) < 0) ?? mix[0];
      const variant = Math.floor(hash01(column, row, 41) * 2);
      const fill = mixTabletopColor(
        entry.art.fill,
        FAR_HAZE,
        0.56 + 0.05 * variant,
      );
      const x = 1.5 * HEX_SIZE * column;
      const y = HEX_HEIGHT * (row + (column % 2) / 2);
      for (const dx of [-width, 0, width]) {
        for (const dy of [-height, 0, height]) {
          const cx = x + dx;
          const cy = y + dy;
          if (
            cx + HEX_SIZE <= 0 ||
            cx - HEX_SIZE >= width ||
            cy + HEX_HEIGHT / 2 <= 0 ||
            cy - HEX_HEIGHT / 2 >= height
          ) {
            continue;
          }
          cells.push({
            x: cx,
            y: cy,
            base: null,
            secondary: null,
            fill,
            variant,
          });
        }
      }
    }
  }
  return { width, height, backdrop, cells };
}

/** Gentle dimming: barely at the rim, deeper only in the far field. */
export function tabletopSurroundShade(
  hexes: readonly IHexCoordinate[],
): IBoardSurroundShade {
  const shade = boardSurroundShade(hexes);
  const [rim, rings] = shade.stops;
  return {
    ...shade,
    stops: [
      [rim[0], 0.06],
      [rings[0], 0.2],
      [1, 0.42],
    ],
  };
}
