/**
 * The ground of the ready-made terrains an encounter offers.
 *
 * Woods, rocks and hills follow the noise of the map generator, so they lie in
 * patches with clearings between them. The share of each terrain is fixed: the
 * hexes with the highest noise get it. A map depends on nothing but the preset,
 * the radius and the map number, so the picture shown before a battle is the
 * map it is fought on. A battle records its map when it opens and never works
 * it out again.
 */
import type { IHex, IHexCoordinate } from '@/types/gameplay';

import { TerrainPreset } from '@/types/encounter';
import { TerrainType, type IHexTerrain } from '@/types/gameplay/TerrainTypes';
import { itemAt } from '@/utils/indexed';

import { PLAYER_DEPLOY_ROW } from './deployRows';
import { coordToKey, hexNeighbors } from './hexMath';
import { terrainStringFromFeatures } from './terrainEncoding';
import {
  applyPresetFeatures,
  assignBuildingComponents,
} from './terrainFeatures';
import { createNoise } from './terrainGenerator';
import { SeededRandom } from './terrainGeneratorTypes';

type Ground = Pick<IHex, 'terrain' | 'elevation'>;

/** Bands of one noise field, highest noise first, each with its share. */
type Bands<Value> = readonly (readonly [value: Value, share: number])[];

interface INaturalGround {
  readonly seed: number;
  /** The first band is the middle of a patch, the next one lies round it. */
  readonly cover: Bands<TerrainType>;
  readonly levels: Bands<number>;
}

const NATURAL_GROUND: Partial<Record<string, INaturalGround>> = {
  [TerrainPreset.LightWoods]: {
    seed: 11,
    cover: [[TerrainType.LightWoods, 0.2]],
    levels: [[1, 0.3]],
  },
  [TerrainPreset.HeavyWoods]: {
    seed: 6,
    cover: [
      [TerrainType.HeavyWoods, 0.33],
      [TerrainType.LightWoods, 0.17],
    ],
    levels: [[1, 0.3]],
  },
  [TerrainPreset.Rough]: {
    seed: 37,
    cover: [[TerrainType.Rough, 0.6]],
    levels: [
      [3, 0.15],
      [2, 0.3],
      [1, 0.3],
    ],
  },
};

const TOWN_SEED = 53;
const TOWN_BUILDING_SHARE = 0.25;
/** What a medium building starts with (MegaMek BuildingType.java:45). */
const TOWN_CONSTRUCTION_FACTOR = 40;

/** Keeps the seeds of two map numbers apart at every size and preset. */
const NUMBER_STEP = 1009;
/** Patterns drawn for one map number before it gets the map without one. */
const MAX_DRAWS = 1000;

/** How far one hex moves through the noise: a patch is a few hexes wide. */
const PATCH_SCALE = 0.22;
/** How far the halves of a map may differ, as a share of all its hexes. */
const UNEVEN_SHARE = 0.05;
/** The height of a hex row, with hex centres one apart. */
const ROW_HEIGHT = 0.866;

/**
 * The rows two sides deploy on, or the edges of a smaller board: the usual
 * ones, and those one in from the edge (`hiddenDeployRow`, `convoyDeployRow`).
 */
const isStartRow = ({ r }: IHexCoordinate, radius: number) =>
  Math.abs(r) === Math.min(PLAYER_DEPLOY_ROW, radius) ||
  Math.abs(r) === radius - 1;

/** The three straight roads through the middle of a town. */
const isTownRoad = ({ q, r }: IHexCoordinate) =>
  q === 0 || r === 0 || q + r === 0;

/** Gives each hex the value of the band its noise falls in. */
function layBands<Value>(
  hexes: readonly IHex[],
  radius: number,
  rng: SeededRandom,
  bands: Bands<Value>,
): ReadonlyMap<IHex, Value> {
  const noise = createNoise(rng, radius + 4);
  const ranked = hexes
    .map((hex) => ({
      hex,
      height: noise(
        (hex.coord.q + hex.coord.r / 2 + radius) * PATCH_SCALE,
        (hex.coord.r + radius) * ROW_HEIGHT * PATCH_SCALE,
      ),
    }))
    .toSorted((a, b) => b.height - a.height);
  const values = new Map<IHex, Value>();
  let from = 0;
  let share = 0;
  for (const [value, part] of bands) {
    share += part;
    const to = Math.round(share * hexes.length);
    for (const { hex } of ranked.slice(from, to)) values.set(hex, value);
    from = to;
  }
  return values;
}

/** Whether both sides start on about as much of each value. */
function isEven<Value>(
  values: ReadonlyMap<IHex, Value>,
  bands: Bands<Value>,
  hexCount: number,
): boolean {
  const allowed = Math.max(1, hexCount * UNEVEN_SHARE);
  return bands.every(([band]) => {
    let lead = 0;
    for (const [{ coord }, value] of values)
      if (value === band) lead += Math.sign(coord.r);
    return Math.abs(lead) <= allowed;
  });
}

/** The first pattern that favours neither side; none after a while. */
function spread<Value>(
  hexes: readonly IHex[],
  radius: number,
  rng: SeededRandom,
  bands: Bands<Value>,
): ReadonlyMap<IHex, Value> | undefined {
  for (let draw = 0; draw < MAX_DRAWS; draw++) {
    const values = layBands(hexes, radius, rng, bands);
    if (isEven(values, bands, hexes.length)) return values;
  }
  return undefined;
}

/**
 * Heavy woods stop a vehicle. They become light woods on the start rows, and
 * where a clearing would be closed in: a pass one hex wide leads out of it. So
 * a vehicle can drive between any two hexes it may stand on, wherever a battle
 * puts it.
 */
function openWoods(
  hexes: readonly IHex[],
  radius: number,
  drawn: ReadonlyMap<IHex, TerrainType>,
): ReadonlyMap<IHex, TerrainType> {
  const covers = new Map(drawn);
  const isHeavy = (hex: IHex) => covers.get(hex) === TerrainType.HeavyWoods;
  for (const hex of hexes)
    if (isHeavy(hex) && isStartRow(hex.coord, radius))
      covers.set(hex, TerrainType.LightWoods);

  const byKey = new Map(hexes.map((hex) => [coordToKey(hex.coord), hex]));
  const cameFrom = new Map<IHex, IHex | undefined>();
  const open = hexes.filter((hex) => !isHeavy(hex)).slice(0, 1);
  for (const hex of open) cameFrom.set(hex, undefined);
  // Open ground first, then the woods hex by hex, so a pass stays short.
  const woods: IHex[] = [];
  for (let at = open.pop(); at; at = open.pop() ?? woods.shift())
    for (const coord of hexNeighbors(at.coord)) {
      const next = byKey.get(coordToKey(coord));
      if (!next || cameFrom.has(next)) continue;
      cameFrom.set(next, at);
      if (isHeavy(next)) {
        woods.push(next);
        continue;
      }
      open.push(next);
      for (
        let back: IHex | undefined = at;
        back && isHeavy(back);
        back = cameFrom.get(back)
      )
        covers.set(back, TerrainType.LightWoods);
    }
  return covers;
}

/** Lowers hexes until no step between neighbours is higher than one level. */
function easeSlopes(hexes: readonly IHex[], levels: Map<string, number>): void {
  for (let level = 0; level < 3; level++)
    for (const { coord } of hexes) {
      if (levels.get(coordToKey(coord)) !== level) continue;
      for (const next of hexNeighbors(coord)) {
        const key = coordToKey(next);
        if ((levels.get(key) ?? 0) > level + 1) levels.set(key, level + 1);
      }
    }
}

function naturalGround(
  hexes: readonly IHex[],
  radius: number,
  { seed, cover, levels: heights }: INaturalGround,
  mapNumber: number,
): ReadonlyMap<string, Ground> | undefined {
  const rng = new SeededRandom(seed + radius + mapNumber * NUMBER_STEP);
  const drawn = spread(hexes, radius, rng, cover);
  const raised = spread(hexes, radius, rng, heights);
  if (!drawn || !raised) return undefined;
  const covers = openWoods(hexes, radius, drawn);
  const levels = new Map(
    hexes.map((hex) => [coordToKey(hex.coord), raised.get(hex) ?? 0]),
  );
  easeSlopes(hexes, levels);
  return new Map(
    hexes.map((hex) => {
      const key = coordToKey(hex.coord);
      return [
        key,
        {
          terrain: covers.get(hex) ?? TerrainType.Clear,
          elevation: levels.get(key) ?? 0,
        },
      ];
    }),
  );
}

/**
 * Three straight roads through the middle, with buildings between them. What
 * the roads, the start rows and the edge leave of a block is one building for
 * each connected part.
 */
function town(
  hexes: readonly IHex[],
  radius: number,
  mapNumber: number,
): ReadonlyMap<string, Ground> {
  const size = radius * 2 + 1;
  const indexOf = ({ q, r }: IHexCoordinate) =>
    (r + radius) * size + q + radius;
  const paved: readonly IHexTerrain[] = Array.from(
    { length: size * size },
    (_, index) => ({
      coordinate: { q: index % size, r: Math.floor(index / size) },
      elevation: 0,
      features: [{ type: TerrainType.Pavement, level: 0 }],
    }),
  );
  const drawn = applyPresetFeatures(
    paved,
    [
      {
        type: TerrainType.Building,
        density: TOWN_BUILDING_SHARE,
        clusterSize: 1,
      },
    ],
    new SeededRandom(TOWN_SEED + radius + mapNumber * NUMBER_STEP),
    size,
    size,
  );
  const lots = [...paved];
  for (const { coord } of hexes)
    if (!isTownRoad(coord) && !isStartRow(coord, radius))
      lots[indexOf(coord)] = itemAt(drawn, indexOf(coord));
  assignBuildingComponents(lots, size, size, () => TOWN_CONSTRUCTION_FACTOR);
  return new Map(
    hexes.map(({ coord }) => {
      const { features } = itemAt(lots, indexOf(coord));
      return [
        coordToKey(coord),
        {
          terrain: isTownRoad(coord)
            ? TerrainType.Road
            : terrainStringFromFeatures(features),
          elevation: features[0]?.type === TerrainType.Building ? 1 : 0,
        },
      ];
    }),
  );
}

/** The ground by hex; undefined for open ground, or a preset nobody knows. */
export function presetGround(
  hexes: readonly IHex[],
  radius: number,
  preset: string | undefined,
  mapNumber = 0,
): ReadonlyMap<string, Ground> | undefined {
  if (preset === TerrainPreset.Urban) return town(hexes, radius, mapNumber);
  const natural = preset === undefined ? undefined : NATURAL_GROUND[preset];
  return (
    natural &&
    (naturalGround(hexes, radius, natural, mapNumber) ??
      naturalGround(hexes, radius, natural, 0))
  );
}
