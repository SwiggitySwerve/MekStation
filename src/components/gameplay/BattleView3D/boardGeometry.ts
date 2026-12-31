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

import { generateHexesInRadius } from '../HexMapDisplay/renderHelpers';
import { canopyDensity } from '../tabletop/sceneryModel';
import { tabletopChannels, tabletopHex } from '../tabletop/tabletopColor';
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

/** Carry the board's palette into the space outside the playable hexes. */
export function boardGroundColour(board: IBoard3D): string {
  if (!board.hexes.length) return terrainColour(undefined);
  const channels = [0, 0, 0];
  for (const { surface } of board.hexes) {
    const rgb = tabletopChannels(surface.fill);
    for (let i = 0; i < 3; i++) channels[i] += rgb[i];
  }
  return tabletopHex(channels.map((c) => c / board.hexes.length));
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

  const hexes: IBoardHex3D[] = [];
  let minTop = 0;
  let extent = 0;
  coords.forEach((coordinate, key) => {
    const terrain = terrainByKey.get(key);
    const feature = getPrimaryTerrainFeature(terrain);
    const elevation = terrain?.elevation ?? 0;
    const terrainType = feature?.type ?? TerrainType.Clear;
    const surface = tabletopSurfaceFor(coordinate, terrain);
    const features = terrain?.features ?? [];
    const depth = isHeldAboveWater(features)
      ? 0
      : (features.find((f) => f.type === TerrainType.Water)?.level ?? 0);
    const topY = (elevation - depth) * LEVEL_HEIGHT;
    const world = hexToWorld(coordinate);
    minTop = Math.min(minTop, topY);
    extent = Math.max(extent, Math.hypot(world.x, world.z));
    hexes.push({
      coordinate,
      key,
      world,
      topY,
      colour: surface.fill,
      terrainType,
      terrain,
      surface,
      links: surface.road
        ? routedDirections(roadLinkDirections(coordinate, terrainByKey))
        : [],
      shores: surface.water ? tabletopShoreEdges(coordinate, terrainByKey) : [],
      waterSurfaceY: surface.water ? elevation * LEVEL_HEIGHT : null,
      treeCount: canopyDensity(features) * TREES_PER_LEVEL,
    });
  });

  const byKey = new Map(hexes.map((hex) => [hex.key, hex]));
  return {
    hexes,
    byKey,
    floorY: minTop - PRISM_FLOOR_LEVELS * LEVEL_HEIGHT,
    extent,
  };
}
