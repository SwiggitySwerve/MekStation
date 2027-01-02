/**
 * Board surround model: the decorative terrain and traced border drawn
 * around the playable board so the map never ends in blank space.
 *
 * Everything here is pure presentation. It creates no playable hexes and
 * reads only terrain the board already paints; transient or concealable
 * features (mines, fire, smoke) are dropped before anything continues
 * outward. Variation is seeded from coordinates, never `Math.random()`.
 */

import type {
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';
import type { TerrainVisualKey } from '@/utils/terrain/terrainVisualMap';

import { HEX_HEIGHT, HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { surfaceKindFor } from '../tabletop/TabletopTile.surface';
import { resolveTerrainStack } from '../terrain/TerrainArtLayer.model';
import { projectMapPoint } from './projection';
import { hexToPixel } from './renderHelpers';

/** Darkest tone of the surround; also the container backdrop. */
export const BOARD_SURROUND_BACKDROP = '#111613';

/** Rings of cell-by-cell continuation before the tiled field takes over. */
export const BOARD_SURROUND_RING_COUNT = 4;

/** Hex columns (even, so the repeat is a lattice vector) and rows per tile. */
const TILE_COLUMNS = 12;
const TILE_ROWS = 6;

/** Features that are transient, may be concealed or were built on clear ground; never continued. */
export const NON_CONTINUING_TERRAIN: ReadonlySet<TerrainType> =
  new Set<TerrainType>([
    TerrainType.Mines,
    TerrainType.Fire,
    TerrainType.Smoke,
    TerrainType.Rampart,
  ]);

export interface IPoint {
  readonly x: number;
  readonly y: number;
}

/** One painted surround hex: a resolved terrain art stack at a centre. */
export interface IBoardSurroundArt extends IHexCoordinate {
  readonly x: number;
  readonly y: number;
  readonly base: TerrainVisualKey | null;
  readonly secondary: TerrainVisualKey | null;
  /** Ground colour under the art, the same one the board paints. */
  readonly fill: string;
  /** 0-3: seeded mirror/tone variant so repeats do not read as copies. */
  readonly variant: number;
}

export interface IBoardSurroundCell extends IBoardSurroundArt {
  /** 1 for hexes touching the board, increasing outward. */
  readonly ring: number;
  /** The board hex whose terrain this cell continues. */
  readonly source: IHexCoordinate;
}

export interface IBoardSurroundTile {
  readonly width: number;
  readonly height: number;
  /** Includes wrapped copies of cells that straddle the tile edge. */
  readonly cells: readonly IBoardSurroundArt[];
}

export interface IRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface IStackArt {
  readonly base: TerrainVisualKey | null;
  readonly secondary: TerrainVisualKey | null;
  readonly fill: string;
}

// -----------------------------------------------------------------------------
// Seeded variation
// -----------------------------------------------------------------------------

export function hash01(q: number, r: number, salt: number): number {
  let h = Math.imul(q | 0, 374761393) ^ Math.imul(r | 0, 668265263);
  h = Math.imul(h ^ Math.imul(salt | 0, 0x27d4eb2d), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// -----------------------------------------------------------------------------
// Terrain stacks
// -----------------------------------------------------------------------------

const CLEAR_ART: IStackArt = {
  base: 'clear',
  secondary: null,
  fill: surfaceKindFor([]).fill,
};

function continuingFeatures(
  terrain: IHexTerrain | undefined,
): readonly ITerrainFeature[] {
  return (terrain?.features ?? []).filter(
    (feature) => !NON_CONTINUING_TERRAIN.has(feature.type),
  );
}

export function stackArtFor(terrain: IHexTerrain | undefined): IStackArt {
  const features = continuingFeatures(terrain);
  if (features.length === 0) return CLEAR_ART;
  return {
    ...resolveTerrainStack(features),
    fill: surfaceKindFor(features).fill,
  };
}

function stackSignature(art: IStackArt): string {
  return `${art.base ?? ''}|${art.secondary ?? ''}|${art.fill}`;
}

export interface IWeightedArt {
  readonly art: IStackArt;
  readonly weight: number;
}

/** The board's terrain mix, in first-seen order for determinism. */
export function boardMix(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): readonly IWeightedArt[] {
  const bySignature = new Map<string, { art: IStackArt; weight: number }>();
  for (const hex of hexes) {
    const art = stackArtFor(terrainLookup.get(coordToKey(hex)));
    const key = stackSignature(art);
    const entry = bySignature.get(key);
    if (entry) entry.weight += 1;
    else bySignature.set(key, { art, weight: 1 });
  }
  return bySignature.size > 0
    ? Array.from(bySignature.values())
    : [{ art: CLEAR_ART, weight: 1 }];
}

function pickFromMix(mix: readonly IWeightedArt[], roll: number): IStackArt {
  const total = mix.reduce((sum, entry) => sum + entry.weight, 0);
  let remaining = roll * total;
  for (const entry of mix) {
    remaining -= entry.weight;
    if (remaining < 0) return entry.art;
  }
  return mix[mix.length - 1].art;
}

/** Roads keep running straight out; everything else may vary. */
function isLinearArt(art: IStackArt): boolean {
  return art.base === 'pavement' && art.secondary === null;
}

function variantFor(q: number, r: number): number {
  return Math.floor(hash01(q, r, 7) * 4);
}

// -----------------------------------------------------------------------------
// Border trace
// -----------------------------------------------------------------------------

function cornerOf(center: IPoint, index: number): IPoint {
  const angle = (Math.PI / 3) * index;
  return {
    x: center.x + HEX_SIZE * Math.cos(angle),
    y: center.y + HEX_SIZE * Math.sin(angle),
  };
}

function pointKey(point: IPoint): string {
  // `+ 0` folds -0 into 0 so a corner at y ≈ ±1e-14 keys identically.
  const snap = (value: number): number => Math.round(value * 1000) / 1000 + 0;
  return `${snap(point.x)},${snap(point.y)}`;
}

/**
 * Closed loops along every hex side between a board hex and a non-board
 * hex. Corners run in one winding per hex, so outer sides chain head to
 * tail; each loop lists its corners once, without repeating the start.
 */
export function boardBoundaryLoops(
  hexes: readonly IHexCoordinate[],
): readonly (readonly IPoint[])[] {
  const board = new Set(hexes.map(coordToKey));
  const next = new Map<string, { from: IPoint; to: IPoint }>();
  const order: string[] = [];
  for (const hex of hexes) {
    const center = hexToPixel(hex);
    for (let side = 0; side < 6; side += 1) {
      const angle = (Math.PI / 3) * side + Math.PI / 6;
      const neighbor = pixelToHex(
        center.x + HEX_HEIGHT * Math.cos(angle),
        center.y + HEX_HEIGHT * Math.sin(angle),
      );
      if (board.has(coordToKey(neighbor))) continue;
      const from = cornerOf(center, side);
      const key = pointKey(from);
      next.set(key, { from, to: cornerOf(center, side + 1) });
      order.push(key);
    }
  }

  const loops: IPoint[][] = [];
  const used = new Set<string>();
  for (const start of order) {
    if (used.has(start)) continue;
    const loop: IPoint[] = [];
    let key = start;
    while (!used.has(key)) {
      const segment = next.get(key);
      if (!segment) break;
      used.add(key);
      loop.push(segment.from);
      key = pointKey(segment.to);
    }
    loops.push(loop);
  }
  return loops;
}

/** SVG path data for the traced loops (each closed with `Z`). */
export function boundaryPathData(
  loops: readonly (readonly IPoint[])[],
): string {
  return loops
    .map(
      (loop) => `M${loop.map((p) => `${round(p.x)},${round(p.y)}`).join('L')}Z`,
    )
    .join(' ');
}

/**
 * SVG path data for one decorative surround hex. Corners are rounded like
 * the traced border so server and browser trig, which can differ in the
 * last bit, serialize the same `d` and hydration matches.
 */
export function boardSurroundHexPath(cx: number, cy: number): string {
  const corners = [0, 1, 2, 3, 4, 5].map((index) =>
    cornerOf({ x: cx, y: cy }, index),
  );
  return boundaryPathData([corners]);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Bounding box of the loops, padded; used for clip and filter regions. */
export function boundaryBounds(
  loops: readonly (readonly IPoint[])[],
  pad: number,
): IRect {
  const points = loops.flat();
  if (points.length === 0)
    return { x: -pad, y: -pad, width: 2 * pad, height: 2 * pad };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  // Rounded like the path data: these land in SVG attributes, where a
  // last-bit trig difference between server and browser breaks hydration.
  return {
    x: round(minX),
    y: round(minY),
    width: round(Math.max(...xs) + pad - minX),
    height: round(Math.max(...ys) + pad - minY),
  };
}

// -----------------------------------------------------------------------------
// Near rings
// -----------------------------------------------------------------------------

interface IRingEntry {
  readonly coord: IHexCoordinate;
  readonly source: IHexCoordinate;
}

/**
 * Hexes in the first `BOARD_SURROUND_RING_COUNT` rings outside the board,
 * each continuing the terrain of a board hex reached by walking inward.
 */
export function boardSurroundCells(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): readonly IBoardSurroundCell[] {
  const mix = boardMix(hexes, terrainLookup);
  const visited = new Set(hexes.map(coordToKey));
  let previous = new Map<string, IRingEntry>(
    hexes.map((hex) => [coordToKey(hex), { coord: hex, source: hex }]),
  );
  const cells: IBoardSurroundCell[] = [];

  for (let ring = 1; ring <= BOARD_SURROUND_RING_COUNT; ring += 1) {
    const current = new Map<string, IRingEntry>();
    for (const entry of previous.values()) {
      for (const neighbor of hexNeighbors(entry.coord)) {
        const key = coordToKey(neighbor);
        if (visited.has(key) || current.has(key)) continue;
        const inward = hexNeighbors(neighbor)
          .map((n) => previous.get(coordToKey(n)))
          .filter((n): n is IRingEntry => n !== undefined);
        const pick =
          inward[Math.floor(hash01(neighbor.q, neighbor.r, 3) * inward.length)];
        current.set(key, { coord: neighbor, source: pick.source });
      }
    }
    for (const [key, entry] of current) {
      visited.add(key);
      cells.push(cellFor(entry, ring, mix, terrainLookup));
    }
    previous = current;
  }
  return cells;
}

function cellFor(
  entry: IRingEntry,
  ring: number,
  mix: readonly IWeightedArt[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): IBoardSurroundCell {
  const { q, r } = entry.coord;
  const continued = stackArtFor(terrainLookup.get(coordToKey(entry.source)));
  const swapChance = 0.06 + 0.06 * ring;
  const art =
    !isLinearArt(continued) && hash01(q, r, 11) < swapChance
      ? pickFromMix(mix, hash01(q, r, 13))
      : continued;
  return {
    ...art,
    ...hexToPixel(entry.coord),
    q,
    r,
    ring,
    source: entry.source,
    variant: variantFor(q, r),
  };
}

// -----------------------------------------------------------------------------
// Far tile
// -----------------------------------------------------------------------------

/**
 * The far-tile lattice: `artFor` gives each hex of a 12 by 6 patch its art,
 * and a hex that straddles an edge is drawn again where it wraps around.
 */
export function wrappedSurroundTile(
  artFor: (
    column: number,
    row: number,
  ) => Omit<IBoardSurroundArt, 'x' | 'y' | 'q' | 'r'>,
): IBoardSurroundTile {
  const width = TILE_COLUMNS * 1.5 * HEX_SIZE;
  const height = TILE_ROWS * HEX_HEIGHT;
  const cells: IBoardSurroundArt[] = [];
  for (let column = 0; column < TILE_COLUMNS; column += 1) {
    for (let row = 0; row < TILE_ROWS; row += 1) {
      const art = artFor(column, row);
      const x = 1.5 * HEX_SIZE * column;
      const y = HEX_HEIGHT * (row + (column % 2) / 2);
      // Both halves of a wrapped hex must select the same layout.
      const hex = pixelToHex(x, y);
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
          cells.push({ ...art, ...hex, x: cx, y: cy });
        }
      }
    }
  }
  return { width, height, cells };
}

/**
 * A repeating patch of hexes drawn from the board's terrain mix. Its size is
 * a whole number of lattice periods and it is placed at the world origin, so
 * the tiled field lines up with the board's hex lattice everywhere.
 */
export function boardSurroundTile(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): IBoardSurroundTile {
  const mix = boardMix(hexes, terrainLookup);
  return wrappedSurroundTile((column, row) => ({
    ...pickFromMix(mix, hash01(column, row, 17)),
    variant: variantFor(column, row),
  }));
}

// -----------------------------------------------------------------------------
// Coverage and shade
// -----------------------------------------------------------------------------

/**
 * Smallest stretch of any projection the map uses, sampled through the
 * projection owner. Rotation preserves length, so step 0 suffices.
 */
function minimumProjectionStretch(): number {
  let min = 1;
  for (let degree = 0; degree < 180; degree += 1) {
    const angle = (degree * Math.PI) / 180;
    const p = projectMapPoint(
      { x: Math.cos(angle), y: Math.sin(angle) },
      'isometric2d',
      0,
    );
    min = Math.min(min, Math.hypot(p.x, p.y));
  }
  // Sampling can miss the exact minimum by a hair; stay conservative.
  return min * 0.9;
}

const MIN_PROJECTION_STRETCH = minimumProjectionStretch();

export function parseViewBox(viewBox: string): IRect {
  const [x = 0, y = 0, width = 0, height = 0] = viewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .map((n) => (Number.isFinite(n) ? n : 0));
  return { x, y, width, height };
}

/**
 * A world-space square that, under any map projection about the origin,
 * covers the whole rendered `viewBox` (which is in projected space).
 */
export function boardSurroundCoverRect(viewBox: string): IRect {
  const { x, y, width, height } = parseViewBox(viewBox);
  const reach = Math.max(
    Math.hypot(x, y),
    Math.hypot(x + width, y),
    Math.hypot(x, y + height),
    Math.hypot(x + width, y + height),
  );
  const half = reach / MIN_PROJECTION_STRETCH + 4 * HEX_SIZE;
  return { x: -half, y: -half, width: 2 * half, height: 2 * half };
}

export interface IBoardSurroundShade {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  /** [offset 0-1, opacity] pairs, darkening outward. */
  readonly stops: readonly (readonly [number, number])[];
}

/** Radial darkening: dim at the rim, deeper through the rings, darkest far. */
export function boardSurroundShade(
  hexes: readonly IHexCoordinate[],
): IBoardSurroundShade {
  const centers = hexes.map(hexToPixel);
  const count = Math.max(1, centers.length);
  const cx = centers.reduce((sum, p) => sum + p.x, 0) / count;
  const cy = centers.reduce((sum, p) => sum + p.y, 0) / count;
  const boardReach =
    Math.max(0, ...centers.map((p) => Math.hypot(p.x - cx, p.y - cy))) +
    HEX_SIZE;
  const ringsReach = boardReach + BOARD_SURROUND_RING_COUNT * HEX_HEIGHT;
  const r = ringsReach + 8 * HEX_HEIGHT;
  return {
    cx,
    cy,
    r,
    stops: [
      [boardReach / r, 0.32],
      [ringsReach / r, 0.5],
      [1, 0.7],
    ],
  };
}
