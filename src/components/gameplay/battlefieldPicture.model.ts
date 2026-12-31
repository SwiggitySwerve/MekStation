/**
 * What a map picture shows: the ground, level, water and steps of each hex,
 * and the key that explains them.
 * @spec docs/features/playing-a-battle.md
 */
import {
  TERRAIN_COLORS,
  TERRAIN_LAYER_ORDER,
  WATER_DEPTH_COLORS,
} from '@/constants/terrain';
import { type IHexGrid } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';

import { mixTabletopColor } from './tabletop/tabletopColor';
import { tabletopDirectionForEdge } from './tabletop/TabletopTile.model';

/** A step down: 1 level, 2 (no vehicle climbs it), 3 or more (no 'Mech walks it). */
export type EdgeStep = 1 | 2 | 3;

export interface IPictureHex {
  readonly q: number;
  readonly r: number;
  /** The topmost terrain of the hex. */
  readonly terrain: TerrainType;
  readonly level: number;
  /** Water depth; absent on dry ground. */
  readonly depth?: number;
  readonly ice: boolean;
  /** Water of depth 0 with nothing over it. */
  readonly ford: boolean;
  readonly fill: string;
  /** Levels down over each edge; edge `i` runs from corner `i` to `i + 1`, corners 60 degrees apart from the right. */
  readonly drops: readonly number[];
}

export type KeySwatch =
  | { readonly kind: 'ground' | 'ford' | 'iceWater'; readonly color: string }
  | { readonly kind: 'edge'; readonly step: EdgeStep };

export interface IKeyEntry {
  readonly id: string;
  readonly label: string;
  readonly swatch: KeySwatch;
}

export interface IMapPicture {
  readonly hexes: readonly IPictureHex[];
  readonly key: readonly IKeyEntry[];
  /** The levels on the map, lowest first, each with its shade of clear ground. */
  readonly levels: readonly {
    readonly level: number;
    readonly fill: string;
  }[];
}

const HIGH_GROUND = '#7a4a1c';
const LOW_GROUND = '#59687a';
const SHADE_PER_LEVEL = 0.1;
const MOST_SHADE = 0.4;

const EDGE_LABELS: Readonly<Record<EdgeStep, string>> = {
  1: '1 Level',
  2: '2 Levels: No Vehicles',
  3: '3 Levels: No Walking',
};

/** The step an edge line shows for a drop of one level or more. */
export const edgeStep = (drop: number): EdgeStep =>
  drop >= 3 ? 3 : drop === 2 ? 2 : 1;

/** `color` as it looks at `level`: browner above level 0, greyer below. */
const shaded = (color: string, level: number) =>
  level === 0
    ? color
    : mixTabletopColor(
        color,
        level > 0 ? HIGH_GROUND : LOW_GROUND,
        Math.min(Math.abs(level) * SHADE_PER_LEVEL, MOST_SHADE),
      );

/** Ice that lies on water; woods and buildings above ice are drawn as themselves. */
const icedWater = ({ ice, depth, terrain }: IPictureHex) =>
  ice && depth !== undefined && TERRAIN_LAYER_ORDER[terrain] <= 1;

/** A terrain type as words. */
function terrainLabel(terrain: TerrainType): string {
  if (terrain === TerrainType.Building) return 'Urban / Buildings';
  return terrain.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The ground of a hex as words, with the depth of its water. */
export function hexName(hex: IPictureHex): string {
  if (icedWater(hex)) return `Ice over Water, Depth ${hex.depth}`;
  if (hex.ford) return 'Ford';
  if (hex.terrain === TerrainType.Water) return `Water, Depth ${hex.depth}`;
  return terrainLabel(hex.terrain);
}

/** Terrain, level, water, fill and steps of every hex. */
function pictureHexes(grid: IHexGrid): IPictureHex[] {
  return Array.from(grid.hexes.values(), (hex) => {
    const features = terrainFeaturesFromString(hex.terrain);
    const terrain =
      getPrimaryTerrainFeatureFromTerrainTag(hex.terrain)?.type ??
      TerrainType.Clear;
    // Depth and ice come from the whole stack: ice lies over its water.
    const depth = features.find((f) => f.type === TerrainType.Water)?.level;
    const ice = features.some((f) => f.type === TerrainType.Ice);
    const level = hex.elevation;
    const neighbors = hexNeighbors(hex.coord);
    const drops = Array.from({ length: 6 }, (_, edge) => {
      const beside = grid.hexes.get(
        coordToKey(neighbors[tabletopDirectionForEdge(edge)]!),
      );
      return beside ? Math.max(0, level - beside.elevation) : 0;
    });
    const water = terrain === TerrainType.Water;
    // Water and ice keep the colour the key names; dry ground is shaded.
    const fill =
      ice && TERRAIN_LAYER_ORDER[terrain] <= 1
        ? depth === undefined
          ? shaded(TERRAIN_COLORS[TerrainType.Ice], level)
          : TERRAIN_COLORS[TerrainType.Ice]
        : water
          ? WATER_DEPTH_COLORS[Math.max(0, Math.min(depth ?? 1, 3))]!
          : shaded(TERRAIN_COLORS[terrain], level);
    return {
      ...hex.coord,
      terrain,
      level,
      depth,
      ice,
      ford: water && depth === 0,
      fill,
      drops,
    };
  });
}

/** One entry for each look on this map: ground by type, water by depth, then the steps. */
function keyEntries(hexes: readonly IPictureHex[]): IKeyEntry[] {
  const ground = (
    id: string,
    label: string,
    color: string,
    kind: 'ground' | 'ford' | 'iceWater' = 'ground',
  ): IKeyEntry => ({ id, label, swatch: { kind, color } });
  const entries = Object.values(TerrainType).flatMap((type) => {
    const here = hexes.filter((hex) => hex.terrain === type);
    if (type === TerrainType.Water) {
      const depths = Array.from(new Set(here.map((hex) => hex.depth ?? 1)));
      return depths
        .sort((a, b) => a - b)
        .map((depth) =>
          depth === 0
            ? ground('ford', 'Ford', WATER_DEPTH_COLORS[0]!, 'ford')
            : ground(
                // Plain `water` is depth 1 and keeps the id it always had.
                depth === 1 ? 'terrain-water' : `terrain-water-${depth}`,
                `Water, Depth ${depth}`,
                WATER_DEPTH_COLORS[Math.min(depth, 3)]!,
              ),
        );
    }
    return here.some((hex) => !icedWater(hex))
      ? [ground(`terrain-${type}`, terrainLabel(type), TERRAIN_COLORS[type])]
      : [];
  });
  if (hexes.some(icedWater)) {
    entries.push(
      ground(
        'ice-over-water',
        'Ice over Water',
        TERRAIN_COLORS[TerrainType.Ice],
        'iceWater',
      ),
    );
  }
  const steps = new Set(
    hexes.flatMap((hex) => hex.drops.filter(Boolean).map(edgeStep)),
  );
  for (const step of ([1, 2, 3] as const).filter((s) => steps.has(s))) {
    entries.push({
      id: `edge-${step}`,
      label: EDGE_LABELS[step],
      swatch: { kind: 'edge', step },
    });
  }
  return entries;
}

/** The hexes of `grid` as they are drawn, with the key and the levels present. */
export function pictureOf(grid: IHexGrid): IMapPicture {
  const hexes = pictureHexes(grid);
  const levels = Array.from(new Set(hexes.map((hex) => hex.level)))
    .sort((a, b) => a - b)
    .map((level) => ({
      level,
      fill: shaded(TERRAIN_COLORS[TerrainType.Clear], level),
    }));
  return { hexes, key: keyEntries(hexes), levels };
}
