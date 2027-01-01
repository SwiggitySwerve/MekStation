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
import { type IHexCoordinate, type IHexGrid } from '@/types/gameplay';
import { isBunker } from '@/types/gameplay/Bunker';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { type PreviewGround } from '@/utils/gameplay/battlefield/previewGround';
import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';

import { homeHeading } from './HexMapDisplay/projection';
import { mixTabletopColor } from './tabletop/tabletopColor';
import { tabletopDirectionForEdge } from './tabletop/TabletopTile.model';
import { hasTrench } from './terrain/TrenchLine';

/** A step down: 1 level, 2 (no vehicle climbs it), 3 or more (no 'Mech walks it). */
export type EdgeStep = 1 | 2 | 3;

/** Field works, drawn with a mark of their own. */
export type WorksPart = 'rampart' | 'bunker' | 'tunnel';
const WORKS_LABELS: Readonly<Record<WorksPart, string>> = {
  rampart: 'Rampart',
  bunker: 'Bunker',
  tunnel: 'Tunnel Entrance',
};

export interface IPictureHex {
  readonly q: number;
  readonly r: number;
  /** The topmost terrain of the hex. */
  readonly terrain: TerrainType;
  readonly level: number;
  /** Water depth; absent on dry ground. */
  readonly depth?: number;
  readonly ice: boolean;
  /** Drawn as ice: nothing stands on the ice. Fill, name and key read this. */
  readonly frozen: boolean;
  /** A trench is dug here too; its mark is drawn under that of the hex. */
  readonly trench?: true;
  /** Water of depth 0 with nothing over it. */
  readonly ford: boolean;
  /** The ground a small mark names, where the fill shows the height only. */
  readonly mark?: TerrainType;
  readonly works?: WorksPart;
  readonly fill: string;
  /** Levels down over each edge; edge `i` runs from corner `i` to `i + 1`, corners 60 degrees apart from the right. */
  readonly drops: readonly number[];
}

export type KeySwatch =
  | {
      readonly kind: 'ground' | 'ford' | 'iceWater';
      readonly color: string;
      readonly mark?: TerrainType;
    }
  | {
      readonly kind: 'works';
      readonly color: string;
      readonly works: WorksPart;
    }
  | { readonly kind: 'edge'; readonly step: EdgeStep };

export interface IKeyEntry {
  readonly id: string;
  readonly label: string;
  readonly swatch: KeySwatch;
}

export interface IMapPicture {
  readonly hexes: readonly IPictureHex[];
  /** Turns of 60 degrees the board is drawn with, as the battle opens on it. */
  readonly turn: number;
  readonly key: readonly IKeyEntry[];
  /** The levels on the map, lowest first, each with its shade of clear ground. */
  readonly levels: readonly {
    readonly level: number;
    readonly fill: string;
  }[];
}

/**
 * The colour of clear ground at level 0 on each kind of ground, and the colour
 * it is shaded toward above that. The four differ from each other at every
 * level from 0 up; snow and rough hexes are marks on the ground's own colour.
 */
export const GROUND_COLORS: Readonly<
  Record<PreviewGround, { readonly flat: string; readonly high: string }>
> = {
  grass: { flat: TERRAIN_COLORS[TerrainType.Clear], high: '#8a6a38' },
  sand: { flat: '#fcf1d3', high: '#b98732' },
  snow: { flat: '#e3e6fa', high: '#667091' },
  rock: { flat: '#cdcbc7', high: '#6f6a64' },
};

/**
 * How far toward the ground's high colour clear ground lies at levels 0 to 4.
 * A map with higher ground spreads the same shades over its levels: a darker
 * colour would hide the edge lines.
 */
const HIGH_SHADES = [0, 0.25, 0.45, 0.65, 0.85] as const;
const SHADED_LEVELS = HIGH_SHADES.length - 1;
/** A dark grey with little blue in it, so a hollow is not taken for water. */
const LOW_GROUND = '#454a50';
/** Woods and other coloured ground are shaded less, to stay their own colour. */
const MOST_SHADE = 0.4;
/** How far toward `LOW_GROUND` levels -1, -2 and -3 or lower lie. */
const LOW_SHADES = [0.48, 0.66, 0.8] as const;

/** Ground whose own grey, brown or white would read as a height. */
const MARKED_GROUND: ReadonlySet<TerrainType> = new Set([
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Pavement,
  TerrainType.Road,
  TerrainType.Bridge,
  TerrainType.Building,
  TerrainType.HeavyIndustrial,
  TerrainType.Mud,
  TerrainType.Snow,
  TerrainType.Mines,
  TerrainType.Smoke,
  TerrainType.Trench,
]);

const EDGE_LABELS: Readonly<Record<EdgeStep, string>> = {
  1: '1 Level: Everyone Can Cross',
  // Walking limits: maxElevationChangeForMovementType (vehicles and infantry
  // 1, 'Mechs and ProtoMechs 2); jumping and flying have none.
  2: "2 Levels: 'Mechs Only",
  3: '3+ Levels: Jump or Fly',
};

/** The step an edge line shows for a drop of one level or more. */
export const edgeStep = (drop: number): EdgeStep =>
  drop >= 3 ? 3 : drop === 2 ? 2 : 1;

/**
 * How far toward its ground's high colour clear ground lies at `level`, on a
 * map whose highest level is `top`.
 */
function highShade(level: number, top: number): number {
  const at = (level * SHADED_LEVELS) / Math.max(top, SHADED_LEVELS);
  const below = Math.floor(at);
  const from = HIGH_SHADES[below]!;
  return from + ((HIGH_SHADES[below + 1] ?? from) - from) * (at - below);
}

/**
 * `color` as it looks at `level` on a ground: toward the ground's high colour
 * above level 0, most at the map's highest level `top`, and dark grey below.
 */
function shaded(
  color: string,
  level: number,
  top: number,
  ground: PreviewGround,
): string {
  if (level === 0) return color;
  const { flat, high } = GROUND_COLORS[ground];
  const clear = color === flat;
  return level > 0
    ? mixTabletopColor(
        color,
        high,
        clear
          ? highShade(level, top)
          : (MOST_SHADE * level) / Math.max(top, SHADED_LEVELS),
      )
    : mixTabletopColor(
        color,
        LOW_GROUND,
        LOW_SHADES[Math.min(-level, LOW_SHADES.length) - 1]!,
      );
}

/** Ice that is drawn, with water under it. */
const icedWater = ({ frozen, depth }: IPictureHex) =>
  frozen && depth !== undefined;

/** A terrain type as words. */
function terrainLabel(terrain: TerrainType): string {
  if (terrain === TerrainType.Building) return 'Urban / Buildings';
  return terrain.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The ground of a hex as words, with the depth of its water and its trench. */
export function hexName(hex: IPictureHex): string {
  if (!hex.trench) return groundName(hex);
  return hex.terrain === TerrainType.Clear && !hex.frozen && !hex.works
    ? terrainLabel(TerrainType.Trench)
    : `${groundName(hex)}, ${terrainLabel(TerrainType.Trench)}`;
}

function groundName(hex: IPictureHex): string {
  if (hex.works) return WORKS_LABELS[hex.works];
  if (icedWater(hex)) return `Ice over Water, Depth ${hex.depth}`;
  if (hex.frozen) return terrainLabel(TerrainType.Ice);
  if (hex.ford) return 'Ford';
  if (hex.terrain === TerrainType.Water) return `Water, Depth ${hex.depth}`;
  return terrainLabel(hex.terrain);
}

/** Terrain, level, water, fill and steps of every hex. */
function pictureHexes(
  grid: IHexGrid,
  top: number,
  ground: PreviewGround,
  ramparts: ReadonlySet<string>,
): IPictureHex[] {
  const { flat } = GROUND_COLORS[ground];
  const entrances = new Set(
    grid.tunnels?.flatMap((tunnel) => tunnel.entrances.map(coordToKey)),
  );
  return Array.from(grid.hexes.values(), (hex) => {
    const features = terrainFeaturesFromString(hex.terrain);
    const main =
      getPrimaryTerrainFeatureFromTerrainTag(hex.terrain)?.type ??
      TerrainType.Clear;
    const terrain = main === TerrainType.Trench ? TerrainType.Clear : main;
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
    // Woods and buildings above ice are drawn as themselves.
    const frozen = ice && TERRAIN_LAYER_ORDER[terrain] <= 1;
    const works = features.some(isBunker)
      ? entrances.has(coordToKey(hex.coord))
        ? 'tunnel'
        : 'bunker'
      : ramparts.has(coordToKey(hex.coord))
        ? 'rampart'
        : undefined;
    const mark = frozen
      ? TerrainType.Ice
      : MARKED_GROUND.has(terrain)
        ? terrain
        : undefined;
    // Water and ice over it keep the colour the key names; the rest is shaded,
    // marked ground as clear ground.
    const fill = frozen
      ? depth === undefined
        ? shaded(TERRAIN_COLORS[TerrainType.Ice], level, top, ground)
        : TERRAIN_COLORS[TerrainType.Ice]
      : water
        ? WATER_DEPTH_COLORS[Math.max(0, Math.min(depth ?? 1, 3))]!
        : shaded(
            mark || terrain === TerrainType.Clear
              ? flat
              : TERRAIN_COLORS[terrain],
            level,
            top,
            ground,
          );
    return {
      ...hex.coord,
      terrain,
      level,
      depth,
      ice,
      frozen,
      // Absent without one, so that such a picture is the one it always was.
      ...(hasTrench(features) && { trench: true as const }),
      ford: water && depth === 0,
      // Works say what the hex is, so nothing lies under their mark.
      mark: works ? undefined : mark,
      works,
      fill,
      drops,
    };
  });
}

/** One entry for each look on this map: ground by type, water by depth, then the steps. */
function keyEntries(hexes: readonly IPictureHex[], clear: string): IKeyEntry[] {
  const entry = (
    id: string,
    label: string,
    color: string,
    kind: 'ground' | 'ford' | 'iceWater' = 'ground',
    mark?: TerrainType,
  ): IKeyEntry => ({
    id,
    label,
    swatch: { kind, color, ...(mark !== undefined && { mark }) },
  });
  const entries = Object.values(TerrainType).flatMap((type) => {
    // A frozen hex is keyed as ice, whatever lies in it.
    const here = hexes.filter((hex) =>
      type === TerrainType.Trench
        ? hex.trench
        : !hex.works && (hex.frozen ? TerrainType.Ice : hex.terrain) === type,
    );
    if (type === TerrainType.Water) {
      // Depths of 3 and more are drawn alike and keyed once.
      const depths = Array.from(
        new Set(here.map((hex) => Math.min(hex.depth ?? 1, 3))),
      );
      return depths
        .sort((a, b) => a - b)
        .map((depth) =>
          depth === 0
            ? entry('ford', 'Ford', WATER_DEPTH_COLORS[0]!, 'ford')
            : entry(
                // Plain `water` is depth 1 and keeps the id it always had.
                depth === 1 ? 'terrain-water' : `terrain-water-${depth}`,
                `Water, Depth ${depth < 3 ? depth : '3+'}`,
                WATER_DEPTH_COLORS[depth]!,
              ),
        );
    }
    return here.some((hex) => !icedWater(hex))
      ? [
          entry(
            `terrain-${type}`,
            terrainLabel(type),
            // Marked ground is drawn as clear ground with its mark.
            MARKED_GROUND.has(type) || type === TerrainType.Clear
              ? clear
              : TERRAIN_COLORS[type],
            'ground',
            MARKED_GROUND.has(type) || type === TerrainType.Ice
              ? type
              : undefined,
          ),
        ]
      : [];
  });
  if (hexes.some(icedWater)) {
    entries.push(
      entry(
        'ice-over-water',
        'Ice over Water',
        TERRAIN_COLORS[TerrainType.Ice],
        'iceWater',
        TerrainType.Ice,
      ),
    );
  }
  for (const works of ['rampart', 'bunker', 'tunnel'] as const) {
    if (!hexes.some((hex) => hex.works === works)) continue;
    entries.push({
      id: `works-${works}`,
      label: WORKS_LABELS[works],
      swatch: {
        kind: 'works',
        color: clear,
        works,
      },
    });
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

/**
 * The hexes of `grid` as they are drawn, with the key and the levels present.
 * `ground` colours clear and marked hexes; it changes no hex. The grid knows a
 * rampart as height only, so the caller says where one lies.
 */
export function pictureOf(
  grid: IHexGrid,
  ground: PreviewGround = 'grass',
  ramparts: readonly IHexCoordinate[] = [],
): IMapPicture {
  const present = Array.from(
    new Set(Array.from(grid.hexes.values(), (hex) => hex.elevation)),
  ).sort((a, b) => a - b);
  const top = present.at(-1) ?? 0;
  const { flat } = GROUND_COLORS[ground];
  const hexes = pictureHexes(
    grid,
    top,
    ground,
    new Set(ramparts.map(coordToKey)),
  );
  const levels = present.map((level) => ({
    level,
    fill: shaded(flat, level, top, ground),
  }));
  return {
    hexes,
    turn: homeHeading(sizeOfGrid(grid)),
    key: keyEntries(hexes, flat),
    levels,
  };
}
