/**
 * The land beyond the edge of the board: one model for the 3D view and the
 * Tabletop. It extends the board surround and keeps its contract: pure
 * presentation from ground the board already shows, without random streams.
 */
import type {
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  mixTabletopColor,
  shadeTabletopColor,
  tabletopChannels,
  tabletopHex,
} from '../tabletop/tabletopColor';
import { tabletopSurfaceFor } from '../tabletop/TabletopTile.surface';
import { hash01, type IPoint } from './HexMapDisplay.boardSurround';
import { hexToPixel } from './renderHelpers';

/** How many rings of land the 3D view and the Tabletop draw past the edge. */
export const LAND_RINGS = 16;
/** From here on, in hex radii from the edge, the land is lost in the haze. A
 * ring is at least 1.5 radii wide, so this lies well within the last one. */
export const LAND_REACH = 1.5 * (LAND_RINGS - 2);
/** Props stand from the second ring on, so that the line stays in the open. */
const FIRST_STANDING_RING = 2;
const BUILDING_KEEP_CHANCE = 0.45;

/** Ground that goes on. Works, marks and what may be hidden never do. */
const LAND_COVER: ReadonlySet<TerrainType> = new Set([
  TerrainType.Pavement,
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.HeavyIndustrial,
  TerrainType.PlantedField,
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Water,
  TerrainType.Sand,
  TerrainType.Mud,
  TerrainType.Snow,
  TerrainType.Ice,
  TerrainType.Swamp,
  TerrainType.Building,
]);

const STANDING_COVER: ReadonlySet<TerrainType> = new Set([
  TerrainType.Building,
  TerrainType.HeavyIndustrial,
]);

/**
 * The line where play ends, in screen pixels at any zoom: ivory on a dark
 * border, which shows on snow and on water. No side, reach or objective has it.
 */
export const EDGE_LINE = [
  { colour: '#10130f', width: 6 },
  { colour: '#f7f0d8', width: 3 },
] as const;

export interface ILandCell extends IHexCoordinate {
  /** 1 for cells touching the board, increasing outward. */
  readonly ring: number;
  /** Made for drawing only: it holds no unit, mark or works. */
  readonly terrain: IHexTerrain;
}

export interface ILandBeyond {
  /** From the edge outward. Never a hex of the board. */
  readonly cells: readonly ILandCell[];
  readonly terrain: ReadonlyMap<string, IHexTerrain>;
  /** How far the board reaches in each of `LAND_DIRECTIONS`, in hex radii. */
  readonly supports: readonly number[];
  /** What the land fades into. */
  readonly haze: string;
}

/** The outward normals that the sides of a hexagon and a rectangle can have. */
export const LAND_DIRECTIONS: readonly IPoint[] = Array.from(
  { length: 12 },
  (_, i) => ({
    x: Math.cos((Math.PI / 6) * i),
    y: Math.sin((Math.PI / 6) * i),
  }),
);

/** How far a point of the map lies outside the board, in hex radii. */
export function distanceBeyond(
  supports: readonly number[],
  { x, y }: IPoint,
): number {
  return LAND_DIRECTIONS.reduce(
    (most, n, i) =>
      Math.max(most, (x * n.x + y * n.y) / HEX_SIZE - supports[i]),
    0,
  );
}

/** The light that is left past the line, on snow as on dark woods. */
export const LAND_DIM = 0.7;
/** Above 1 the haze gathers slowly at first. */
export const LAND_HAZE_BEND = 1.15;
/** How much of the haze lies over land so far outside. */
export function landHaze(distance: number): number {
  return Math.min(1, distance / LAND_REACH) ** LAND_HAZE_BEND;
}
/** A colour of the land under so much haze. */
export function landTone(colour: string, haze: string, share: number): string {
  return mixTabletopColor(shadeTabletopColor(colour, LAND_DIM), haze, share);
}

const isWater = ({ type }: ITerrainFeature): boolean =>
  type === TerrainType.Water || type === TerrainType.Ice;

/** What of a hex goes on past the edge, without the traces of the battle. */
function landCover(
  terrain: IHexTerrain | undefined,
): readonly ITerrainFeature[] {
  return (terrain?.features ?? [])
    .filter((feature) => LAND_COVER.has(feature.type))
    .map(({ type, level }) => ({ type, level }));
}

/** Everything of a board that the land beyond it depends on. */
function landKey(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): string {
  return hexes
    .map((hex) => {
      const key = coordToKey(hex);
      const terrain = terrainLookup.get(key);
      const ground = (terrain?.features ?? [])
        .filter(({ type }) => LAND_COVER.has(type) || ROADS.has(type))
        .map(({ type, level }) => `${type}${level}`);
      return `${key}:${terrain?.elevation ?? 0}${ground.join()}`;
    })
    .join(';');
}

const ROADS: ReadonlySet<TerrainType> = new Set([
  TerrainType.Road,
  TerrainType.Bridge,
]);
const hasRoad = (terrain: IHexTerrain | undefined): boolean =>
  terrain?.features.some(({ type }) => ROADS.has(type)) ?? false;

/** The cells that carry on a road which ends at the edge, straight out. */
function roadsOut(
  hexes: readonly IHexCoordinate[],
  board: ReadonlySet<string>,
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): ReadonlySet<string> {
  const out = new Set<string>();
  for (const hex of hexes) {
    if (!hasRoad(terrainLookup.get(coordToKey(hex)))) continue;
    const around = hexNeighbors(hex);
    const outward = (d: number) => !board.has(coordToKey(around[d % 6]));
    const links = [0, 1, 2, 3, 4, 5].filter((d) =>
      hasRoad(terrainLookup.get(coordToKey(around[d]))),
    );
    if (links.length !== 1) continue;
    const direction = [3, 2, 4].map((d) => links[0] + d).find(outward);
    if (direction === undefined) continue;
    let at: IHexCoordinate = hex;
    for (let ring = 0; ring < LAND_RINGS; ring++) {
      at = hexNeighbors(at)[direction % 6];
      out.add(coordToKey(at));
    }
  }
  return out;
}

/** A smooth wave over the map between -1 and 1, `size` hexes from hill to hill.
 * It hangs on the place alone, so a map always has the same. */
function drift(q: number, r: number, size: number, salt: number): number {
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [u, v] = [q / size, r / size];
  const [a, b] = [Math.floor(u), Math.floor(v)];
  const [s, t] = [ease(u - a), ease(v - b)];
  const row = (at: number) =>
    hash01(a, at, salt) * (1 - s) + hash01(a + 1, at, salt) * s;
  return 2 * (row(b) * (1 - t) + row(b + 1) * t) - 1;
}

/** How wide a stretch of the edge settles the height of the land before it. */
const SETTLE_HEXES = 7;
/** The part of the way to that height that each ring goes. */
const SETTLE_SHARE = 0.24;

/**
 * The height that the land before each hex of the edge comes to: the mean of
 * the edge around it. Steps of the edge so end within a few hexes instead of
 * running on in straight lines. `rough` is how uneven the whole edge is.
 */
function settledHeights(
  edge: readonly IHexCoordinate[],
  level: (hex: IHexCoordinate) => number,
): { readonly heights: ReadonlyMap<string, number>; readonly rough: number } {
  const places = edge.map((hex) => ({ ...hexToPixel(hex), at: level(hex) }));
  const heights = new Map<string, number>();
  edge.forEach((hex, i) => {
    let [sum, weights] = [0, 0];
    for (const { x, y, at } of places) {
      const far =
        Math.hypot(x - places[i].x, y - places[i].y) /
        (SETTLE_HEXES * HEX_HEIGHT);
      const weight = Math.exp(-far * far);
      sum += at * weight;
      weights += weight;
    }
    heights.set(coordToKey(hex), sum / weights);
  });
  const levels = places.map(({ at }) => at);
  const rough = Math.min(1, Math.max(...levels) - Math.min(...levels));
  return { heights, rough: levels.length ? rough : 0 };
}

/** Levels that the land may rise for each hex radius it lies further outside.
 * So much hides no hex of the edge, even from the flattest view in 3D. */
export const LAND_RISE = 0.56;

/** The highest level from which ground at `hex` hides nothing of the edge. */
function clearOf(
  edge: readonly (IPoint & { readonly at: number })[],
  hex: IHexCoordinate,
): number {
  const { x, y } = hexToPixel(hex);
  return edge.reduce((lowest, place) => {
    const gap = Math.hypot(x - place.x, y - place.y) - HEX_HEIGHT;
    const rise = (LAND_RISE * Math.max(0, gap)) / HEX_SIZE;
    return Math.min(lowest, Math.floor(place.at + rise));
  }, Infinity);
}

/** The widest mouth, in hexes, that is a river and not a coast. */
const RIVER_WIDEST = 9;
/** Water with one mouth that reaches no further inside than this is a pond. */
const POND_DEEPEST = 7;

interface IRiversOut {
  /** The hex at the edge whose water runs through a cell outside. */
  readonly cells: ReadonlyMap<string, IHexCoordinate>;
  /** For each hex of a river mouth the ground of its bank. */
  readonly banks: ReadonlyMap<string, readonly ITerrainFeature[]>;
  /** The hexes of the ponds that lie at the edge. */
  readonly ponds: ReadonlySet<string>;
}

/**
 * Carries each river that reaches the edge straight on at its own width. Left
 * to the nearest hex of the edge, one that leaves at a corner would widen to a
 * sea there. A longer stretch of water is a coast and does just that, and a
 * pond ends outside as it does inside.
 */
function riversOut(
  hexes: readonly IHexCoordinate[],
  board: ReadonlySet<string>,
  at: (hex: IHexCoordinate) => IHexTerrain | undefined,
): IRiversOut {
  const onBoard = (hex: IHexCoordinate) => board.has(coordToKey(hex));
  const wet = (hex: IHexCoordinate) => landCover(at(hex)).some(isWater);
  const mouths = new Map(
    hexes
      .filter((hex) => wet(hex) && !hexNeighbors(hex).every(onBoard))
      .map((hex) => [coordToKey(hex), hex]),
  );
  const cells = new Map<string, IHexCoordinate>();
  const banks = new Map<string, readonly ITerrainFeature[]>();
  const ponds = new Set<string>();
  const seen = new Set<string>();
  for (const [start, first] of mouths) {
    if (seen.has(start)) continue;
    seen.add(start);
    const mouth = [first];
    for (const hex of mouth)
      for (const next of hexNeighbors(hex)) {
        const key = coordToKey(next);
        if (!mouths.has(key) || seen.has(key)) continue;
        seen.add(key);
        mouth.push(next);
      }
    if (mouth.length > RIVER_WIDEST) continue;
    const out = { x: 0, y: 0 };
    let bank: readonly ITerrainFeature[] = [];
    for (const hex of mouth) {
      const from = hexToPixel(hex);
      for (const next of hexNeighbors(hex)) {
        if (onBoard(next)) {
          if (!wet(next)) bank = landCover(at(next));
          continue;
        }
        const to = hexToPixel(next);
        out.x += to.x - from.x;
        out.y += to.y - from.y;
      }
    }
    const pond = pondOf(mouth, mouths, (hex) => onBoard(hex) && wet(hex));
    if (pond) {
      for (const key of pond) ponds.add(key);
      for (const hex of mouth) banks.set(coordToKey(hex), bank);
      continue;
    }
    const length = Math.hypot(out.x, out.y);
    // A board so small that the water leaves it on all sides is a sea.
    if (length < 1) continue;
    for (const hex of mouth) {
      banks.set(coordToKey(hex), bank);
      const from = hexToPixel(hex);
      for (let step = 1; step <= 2 * LAND_RINGS + 2; step++) {
        const far = (step * HEX_HEIGHT) / 2 / length;
        // It winds a little, all of its width alike.
        const aside =
          ((Math.min(1, step / 8) * 1.6 * HEX_HEIGHT) / length) *
          drift(step, first.q + first.r, 9, 41);
        const cell = pixelToHex(
          from.x + out.x * far - out.y * aside,
          from.y + out.y * far + out.x * aside,
        );
        const key = coordToKey(cell);
        if (!board.has(key) && !cells.has(key)) cells.set(key, hex);
      }
    }
  }
  return { cells, banks, ponds };
}

/** The whole water behind a mouth, if it is a pond. */
function pondOf(
  mouth: readonly IHexCoordinate[],
  mouths: ReadonlyMap<string, IHexCoordinate>,
  wet: (hex: IHexCoordinate) => boolean,
): ReadonlySet<string> | null {
  const water = new Set(mouth.map(coordToKey));
  let shore = mouth;
  for (let depth = 0; shore.length; depth++) {
    if (depth > POND_DEEPEST) return null;
    const next: IHexCoordinate[] = [];
    for (const hex of shore.flatMap((from) => hexNeighbors(from))) {
      const key = coordToKey(hex);
      if (water.has(key) || !wet(hex)) continue;
      // It leaves the board elsewhere too.
      if (mouths.has(key)) return null;
      water.add(key);
      next.push(hex);
    }
    shore = next;
  }
  return water;
}

interface ILandStep {
  readonly coord: IHexCoordinate;
  /** The hex of the edge that this land carries on. */
  readonly source: IHexCoordinate;
  readonly wet: boolean;
  /** Level before rounding. */
  readonly level: number;
}

/** The hex as far inside the edge as `coord` lies outside, or the edge itself. */
function reflected(
  coord: IHexCoordinate,
  source: IHexCoordinate,
  ring: number,
): IHexCoordinate {
  const from = hexToPixel(source);
  const to = hexToPixel(coord);
  const back = (ring - 1) / ring;
  return pixelToHex(
    from.x - (to.x - from.x) * back,
    from.y - (to.y - from.y) * back,
  );
}

function makeLand(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): ILandBeyond {
  const at = (hex: IHexCoordinate) => terrainLookup.get(coordToKey(hex));
  const level = (hex: IHexCoordinate) => at(hex)?.elevation ?? 0;
  const board = new Set(hexes.map(coordToKey));
  const roads = roadsOut(hexes, board, terrainLookup);
  const rivers = riversOut(hexes, board, at);
  const edge = hexes.filter(
    (hex) => !hexNeighbors(hex).every((next) => board.has(coordToKey(next))),
  );
  const { heights, rough } = settledHeights(edge, level);
  const rim = edge.map((hex) => ({ ...hexToPixel(hex), at: level(hex) }));
  const visited = new Set(board);
  const cells: ILandCell[] = [];
  let previous = new Map<string, ILandStep>(
    hexes.map((hex) => [
      coordToKey(hex),
      { coord: hex, source: hex, wet: false, level: level(hex) },
    ]),
  );
  for (let ring = 1; ring <= LAND_RINGS; ring++) {
    const current = new Map<string, ILandStep>();
    for (const { coord: inner } of previous.values())
      for (const coord of hexNeighbors(inner)) {
        const key = coordToKey(coord);
        if (visited.has(key) || current.has(key)) continue;
        const inward = hexNeighbors(coord)
          .map((n) => previous.get(coordToKey(n)))
          .filter((n): n is ILandStep => n !== undefined);
        const flat = hexToPixel(coord);
        // A coast or the rim of a wood bends the further out it is.
        const bend = Math.min(ring - 1, 5) * 0.5 * HEX_HEIGHT;
        const here = {
          x: flat.x + bend * drift(coord.q, coord.r, 5, 43),
          y: flat.y + bend * drift(coord.q, coord.r, 5, 47),
        };
        const gap = ({ source }: ILandStep) => {
          const { x, y } = hexToPixel(source);
          return Math.round(Math.hypot(x - here.x, y - here.y));
        };
        // At the edge the lowest neighbour, so that no land stands before a
        // playable hex. Further out the nearest hex of the edge.
        const nearest = inward.reduce((best, next) =>
          (ring === 1 ? next.level - best.level : gap(next) - gap(best)) < 0
            ? next
            : best,
        );
        const river = rivers.cells.get(key);
        const mirror = reflected(coord, nearest.source, ring);
        // No deeper than a pond is, or it would show one from across the map.
        const pond =
          !river &&
          ring <= POND_DEEPEST + 1 &&
          rivers.ponds.has(coordToKey(mirror));
        const source = river ?? (pond ? mirror : nearest.source);
        const wet =
          river !== undefined ||
          pond ||
          (!rivers.banks.has(coordToKey(source)) &&
            landCover(at(source)).some(isWater));
        const before =
          inward.reduce((sum, n) => sum + n.level, 0) / inward.length;
        const settled =
          (heights.get(coordToKey(source)) ?? 0) +
          rough * 1.1 * drift(coord.q, coord.r, 6, 37);
        current.set(key, {
          coord,
          source,
          wet,
          level:
            ring === 1
              ? level(nearest.source)
              : Math.min(
                  clearOf(rim, coord),
                  wet
                    ? level(source)
                    : before + (settled - before) * SETTLE_SHARE,
                ),
        });
      }
    for (const [key, { coord, source, wet, level: height }] of current) {
      visited.add(key);
      cells.push({
        ...coord,
        ring,
        terrain: {
          coordinate: coord,
          elevation: Math.round(height),
          features: roads.has(key)
            ? [{ type: TerrainType.Road, level: 1 }]
            : wet
              ? landCover(at(source))
              : dryCover(
                  coord,
                  ring,
                  landCover(at(reflected(coord, source, ring))),
                  rivers.banks.get(coordToKey(source)) ?? landCover(at(source)),
                ),
        },
      });
    }
    previous = current;
  }
  return {
    cells,
    terrain: new Map(cells.map((cell) => [coordToKey(cell), cell.terrain])),
    supports: supportsOf(hexes),
    haze: hazeOf(hexes, terrainLookup),
  };
}

/** Dry cover lies as it does inside the edge; before water there, as at it. */
function dryCover(
  coord: IHexCoordinate,
  ring: number,
  inside: readonly ITerrainFeature[],
  edge: readonly ITerrainFeature[],
): readonly ITerrainFeature[] {
  const cover = inside.some(isWater) ? edge : inside;
  const stands =
    ring >= FIRST_STANDING_RING &&
    hash01(coord.q, coord.r, 23) < BUILDING_KEEP_CHANCE;
  return cover
    .filter(({ type }) => stands || !STANDING_COVER.has(type))
    .map((feature) =>
      feature.type === TerrainType.Building
        ? { ...feature, level: Math.min(2, feature.level) }
        : feature,
    );
}

function supportsOf(hexes: readonly IHexCoordinate[]): readonly number[] {
  return LAND_DIRECTIONS.map((n, i) => {
    const corner = i % 2 ? Math.sqrt(3) / 2 : 1;
    return hexes.reduce((most, hex) => {
      const { x, y } = hexToPixel(hex);
      return Math.max(most, (x * n.x + y * n.y) / HEX_SIZE + corner);
    }, 0);
  });
}

/** Cover with a colour of its own, which is not that of the climate. */
const COVERED: ReadonlySet<TerrainType> = new Set([
  TerrainType.Water,
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.Building,
  TerrainType.HeavyIndustrial,
  TerrainType.Pavement,
  TerrainType.Rubble,
]);

/** The open ground of the board in one tone, as dim as the land before it:
 * green, sand or snow as the climate has it. */
function hazeOf(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): string {
  const open = hexes.filter(
    (hex) =>
      !landCover(terrainLookup.get(coordToKey(hex))).some(({ type }) =>
        COVERED.has(type),
      ),
  );
  const ground = open.length ? open : hexes;
  const sum = [0, 0, 0];
  for (const hex of ground) {
    const { fill } = tabletopSurfaceFor(
      hex,
      terrainLookup.get(coordToKey(hex)),
    );
    tabletopChannels(fill).forEach((channel, i) => (sum[i] += channel));
  }
  const count = Math.max(1, ground.length);
  return shadeTabletopColor(
    tabletopHex(sum.map((channel) => channel / count)),
    LAND_DIM,
  );
}

interface IKnownLand {
  readonly hexes: readonly IHexCoordinate[];
  readonly land: ILandBeyond;
  /** The ground of the board and of the land, once asked for. */
  ground?: ReadonlyMap<string, IHexTerrain>;
}
const known = new WeakMap<ReadonlyMap<string, IHexTerrain>, IKnownLand>();
/** The last board's land: smoke or mines give a new lookup but the same land. */
let last: { readonly key: string; readonly land: ILandBeyond } | null = null;

function knownLand(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): IKnownLand {
  const before = known.get(terrainLookup);
  if (before?.hexes === hexes) return before;
  // In one order, so that both views of a board share one land.
  const sorted = [...hexes].sort((a, b) => a.q - b.q || a.r - b.r);
  const key = landKey(sorted, terrainLookup);
  if (last?.key !== key) last = { key, land: makeLand(sorted, terrainLookup) };
  const entry: IKnownLand = { hexes, land: last.land };
  known.set(terrainLookup, entry);
  return entry;
}

/**
 * The land around a board, for the 3D view and the Tabletop alike. It follows
 * from the ground of the board alone and nothing of it is stored.
 */
export function landBeyond(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): ILandBeyond {
  return knownLand(hexes, terrainLookup).land;
}

/** The ground of the board with the land, for a shore or a road at the edge. */
export function groundWithLand(
  hexes: readonly IHexCoordinate[],
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): ReadonlyMap<string, IHexTerrain> {
  const entry = knownLand(hexes, terrainLookup);
  entry.ground ??= new Map([...entry.land.terrain, ...terrainLookup]);
  return entry.ground;
}
