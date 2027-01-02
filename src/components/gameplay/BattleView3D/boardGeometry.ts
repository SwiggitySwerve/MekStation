/** Ground and water levels, projection and materials for the Orbit board.
 * @spec docs/features/playing-a-battle.md
 */
import {
  TerrainType,
  type IHexCoordinate,
  type IHexTerrain,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { getPrimaryTerrainFeature } from '@/utils/gameplay/terrainMovementCost';
import { isHeldAboveWater } from '@/utils/gameplay/waterDepth';

import {
  groundWithLand,
  LAND_DIRECTIONS,
  LAND_REACH,
  LAND_RINGS,
  landBeyond,
  type ILandBeyond,
} from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import { generateHexesInRadius } from '../HexMapDisplay/renderHelpers';
import { canopyDensity } from '../tabletop/sceneryModel';
import { tabletopShoreEdges } from '../tabletop/TabletopTile.model';
import {
  tabletopSurfaceFor,
  type ITabletopSurface,
} from '../tabletop/TabletopTile.surface';
import { roadLinkDirections } from '../terrain/TerrainCartography.model';
import { routedDirections } from '../terrain/TerrainRoadNetwork.model';

/** World units per elevation level (a hex is 1 unit centre-to-vertex). */
export const LEVEL_HEIGHT = 0.4;
/** Thickness above the water plane of the rendered water slab. */
export const WATER_HALF_HEIGHT = 0.015;
/** Prism depth below the lowest hex top so every hex has a visible side. */
const PRISM_FLOOR_LEVELS = 2;

export interface IWorldPoint {
  readonly x: number;
  readonly z: number;
}

/**
 * Flat-top axial layout with size 1; the same maths as `hexToPixel`, with
 * pixel y mapped to world z so north (screen up) is world -z.
 */
export function hexToWorld({ q, r }: IHexCoordinate): IWorldPoint {
  return { x: 1.5 * q, z: (Math.sqrt(3) / 2) * q + Math.sqrt(3) * r };
}

export interface IBoardHex3D {
  readonly coordinate: IHexCoordinate;
  readonly key: string;
  readonly world: IWorldPoint;
  /** Height of the hex top surface (the ground units stand on). */
  readonly topY: number;
  readonly colour: string;
  readonly terrainType: TerrainType;
  /** The same terrain and edge decisions used by the illustrated boards.
   * @spec docs/features/playing-a-battle.md */
  readonly terrain: IHexTerrain | undefined;
  readonly surface: ITabletopSurface;
  readonly links: readonly number[];
  readonly shores: readonly number[];
  /** Water surface height when the hex holds water, else null. */
  readonly waterSurfaceY: number | null;
  /** Number of trees to scatter (woods and jungle). */
  readonly treeCount: number;
}

export interface IBoard3D {
  readonly hexes: readonly IBoardHex3D[];
  readonly byKey: ReadonlyMap<string, IBoardHex3D>;
  /** Bottom of every hex prism. */
  readonly floorY: number;
  /** Distance from the board centre to the furthest hex centre. */
  readonly extent: number;
  /** What goes on past the edge: drawn, never played on. */
  readonly beyond: ILandBeyond;
}

/** Elevation at the surface, independent of the thickness of the water mesh. */
export function terrainLevel(hex: IBoardHex3D): number {
  return hex.waterSurfaceY ?? hex.topY;
}

/** Visible top of the placed geometry, including the face of a water slab. */
export function renderedTop(hex: IBoardHex3D): number {
  return (
    terrainLevel(hex) + (hex.waterSurfaceY === null ? 0 : WATER_HALF_HEIGHT)
  );
}

/** Bridge paint above the rendered top. The deck carries the units. */
export const BRIDGE_LIFT = { rail: 0.002, deck: 0.005, planks: 0.008 } as const;

/** Where a unit's feet are drawn: on a bridge deck, else the hex top. Its
 * shadow then clears the planks and stays below the movement tint. */
export function standingY(hex: IBoardHex3D): number {
  return hex.surface.bridge ? renderedTop(hex) + BRIDGE_LIFT.deck : hex.topY;
}

/** The ground pigment beneath the props, including elevation and local tone. */
export function terrainColour(terrain: IHexTerrain | undefined): string {
  return tabletopSurfaceFor(terrain?.coordinate ?? { q: 0, r: 0 }, terrain)
    .fill;
}

/** Three trees for each level of woods or jungle. */
const TREES_PER_LEVEL = 3;

/**
 * Every hex inside the board radius, plus any terrain hex outside it, with
 * world position, heights and colour. Missing terrain is clear level 0, as on
 * the SVG board.
 */
export function buildBoard3D(
  radius: number,
  hexTerrain: readonly IHexTerrain[],
): IBoard3D {
  const terrainByKey = new Map<string, IHexTerrain>();
  for (const terrain of hexTerrain) {
    terrainByKey.set(coordToKey(terrain.coordinate), terrain);
  }
  const coords = new Map<string, IHexCoordinate>();
  for (const coord of generateHexesInRadius(radius)) {
    coords.set(coordToKey(coord), coord);
  }
  terrainByKey.forEach((terrain, key) => {
    if (!coords.has(key)) coords.set(key, terrain.coordinate);
  });

  // The ground past the edge decides where a shore or a road ends.
  const playable = [...coords.values()];
  const beyond = landBeyond(playable, terrainByKey);
  const ground = groundWithLand(playable, terrainByKey);
  const hexes: IBoardHex3D[] = [];
  let minTop = 0;
  let extent = 0;
  coords.forEach((coordinate) => {
    const hex = boardHex3D(
      coordinate,
      terrainByKey.get(coordToKey(coordinate)),
      ground,
    );
    minTop = Math.min(minTop, hex.topY);
    extent = Math.max(extent, Math.hypot(hex.world.x, hex.world.z));
    hexes.push(hex);
  });

  const byKey = new Map(hexes.map((hex) => [hex.key, hex]));
  return {
    hexes,
    byKey,
    floorY: minTop - PRISM_FLOOR_LEVELS * LEVEL_HEIGHT,
    extent,
    beyond,
  };
}

/** One hex as the 3D view draws it. */
function boardHex3D(
  coordinate: IHexCoordinate,
  terrain: IHexTerrain | undefined,
  ground: ReadonlyMap<string, IHexTerrain>,
): IBoardHex3D {
  const feature = getPrimaryTerrainFeature(terrain);
  const elevation = terrain?.elevation ?? 0;
  const surface = tabletopSurfaceFor(coordinate, terrain);
  const features = terrain?.features ?? [];
  const depth = isHeldAboveWater(features)
    ? 0
    : (features.find((f) => f.type === TerrainType.Water)?.level ?? 0);
  return {
    coordinate,
    key: coordToKey(coordinate),
    world: hexToWorld(coordinate),
    topY: (elevation - depth) * LEVEL_HEIGHT,
    colour: surface.fill,
    terrainType: feature?.type ?? TerrainType.Clear,
    terrain,
    surface,
    links: surface.road
      ? routedDirections(roadLinkDirections(coordinate, ground))
      : [],
    shores: surface.water ? tabletopShoreEdges(coordinate, ground) : [],
    waterSurfaceY: surface.water ? elevation * LEVEL_HEIGHT : null,
    treeCount: canopyDensity(features) * TREES_PER_LEVEL,
  };
}

const landBoards = new WeakMap<ILandBeyond, IBoard3D>();

/** The land past the edge as a board of its own, so that the same paint, roads
 * and trees draw it. Its `byKey` also knows the hexes of the board. Smoke or
 * mines make a new board before the same land, which then stays as drawn. */
export function landBoard3D(board: IBoard3D): IBoard3D {
  const { beyond } = board;
  const known = landBoards.get(beyond);
  if (known) return known;
  const ground = new Map(beyond.terrain);
  for (const { key, terrain } of board.hexes)
    if (terrain) ground.set(key, terrain);
  const hexes = beyond.cells.map((cell) =>
    boardHex3D({ q: cell.q, r: cell.r }, cell.terrain, ground),
  );
  const byKey = new Map(board.byKey);
  let floorY = board.floorY;
  for (const hex of hexes) {
    byKey.set(hex.key, hex);
    floorY = Math.min(floorY, hex.topY - LEVEL_HEIGHT);
  }
  const land = { ...board, hexes, byKey, floorY };
  landBoards.set(beyond, land);
  return land;
}

/** The mean height of the last ring of land toward each of `LAND_DIRECTIONS`. */
export function landEnd({ beyond }: IBoard3D): readonly number[] {
  const last = beyond.cells
    .filter(({ ring }) => ring === LAND_RINGS)
    .map((cell) => ({
      ...hexToWorld(cell),
      y: cell.terrain.elevation * LEVEL_HEIGHT,
    }));
  return LAND_DIRECTIONS.map((n, i) => {
    const there = last.filter(
      ({ x, z }) => x * n.x + z * n.y > beyond.supports[i] + LAND_REACH,
    );
    return there.reduce((sum, { y }) => sum + y, 0) / Math.max(1, there.length);
  });
}
