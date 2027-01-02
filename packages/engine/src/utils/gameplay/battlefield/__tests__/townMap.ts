/** Reads a finished map with a settlement, for the tests of settlements. */
import type {
  BattlefieldRadius,
  IBattlefield,
  IGeneratorNeeds,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { type IBattlefieldBoard, boardOf, hexGap } from '../board';
import { stepsOn } from '../crossing';
import { parts, range } from '../draft';
import { generateBattlefield } from '../generate';
import { mainGround } from '../lanes';
import { canMake } from '../pairs';
import { ROAD_LEVEL_PAVED } from '../settlement/roads';
import { TRIAL_SITES } from './trialSites';

/** The trial sites a town can stand on, without one. */
export const TOWN_SITES: readonly ISiteProfile[] = Object.values(TRIAL_SITES)
  .flatMap((waters) => Object.values(waters!))
  .filter(({ landform, water }) => canMake(landform, water, 'town'));

/** The map of a site and seed; a test without one fails. */
export function madeMap(
  site: ISiteProfile,
  seed: number,
  radius: BattlefieldRadius,
  needs?: IGeneratorNeeds,
): IBattlefield {
  const result = generateBattlefield({ site, seed, radius }, needs);
  if (!result.ok) throw new Error(`no map: ${site.landform} ${seed} ${radius}`);
  return result.battlefield;
}

/** A finished map by hex index of its board. */
export interface ITownMap {
  readonly board: IBattlefieldBoard;
  readonly all: readonly number[];
  readonly level: readonly number[];
  readonly is: (i: number, ...types: readonly TerrainType[]) => boolean;
  readonly isRoad: (i: number) => boolean;
  /** The hexes of each building, by its name; fuel tanks have none. */
  readonly buildings: ReadonlyMap<string, readonly number[]>;
  readonly floors: (i: number) => number;
  /** The level of the road on a hex: 1 is paved. */
  readonly roadLevel: (i: number) => number | undefined;
  /** Road hexes that touch in a ring of three. */
  readonly triangles: number;
  /** Open dry hexes and hexes on a bridge that walkers cannot reach. */
  readonly shut: readonly number[];
}

export function readTown({ hexes, recipe }: IBattlefield): ITownMap {
  const board = boardOf(hexagonOf(recipe.radius));
  const features = hexes.map((hex) => hex.features);
  const level = hexes.map((hex) => hex.elevation);
  const all = range(board.count);
  const is: ITownMap['is'] = (i, ...types) =>
    features[i]!.some(({ type }) => types.includes(type));
  const isRoad = (i: number) => is(i, TerrainType.Road, TerrainType.Bridge);
  const buildings = new Map<string, number[]>();
  for (const i of all)
    for (const { type, buildingId } of features[i]!)
      if (type === TerrainType.Building && buildingId !== undefined)
        buildings.set(buildingId, [...(buildings.get(buildingId) ?? []), i]);
  const main = mainGround(
    board,
    stepsOn(hexes, hexagonOf(recipe.radius), 'walk'),
  );
  return {
    board,
    all,
    level,
    is,
    isRoad,
    buildings,
    floors: (i) =>
      features[i]!.find(({ type }) => type === TerrainType.Building)?.level ??
      0,
    roadLevel: (i) =>
      features[i]!.find(({ type }) => type === TerrainType.Road)?.level,
    triangles: all.filter((i) =>
      board.near[i]!.some(
        (a) =>
          a > i &&
          board.near[a]!.some(
            (b) =>
              b > a && board.near[i]!.includes(b) && [i, a, b].every(isRoad),
          ),
      ),
    ).length,
    shut: all.filter(
      (i) =>
        !main.has(i) &&
        !is(i, TerrainType.Building) &&
        (!is(i, TerrainType.Water) || is(i, TerrainType.Bridge)),
    ),
  };
}

/** The hex the houses lie nearest to, all together. */
export function middleOf({ board, buildings }: ITownMap): number {
  const houses = Array.from(buildings.values()).flat();
  const sum = (i: number) =>
    houses.reduce((total, h) => total + hexGap(board, i, h), 0);
  return range(board.count).reduce((best, i) =>
    sum(i) < sum(best) ? i : best,
  );
}

const mean = (of: readonly number[]) =>
  of.reduce((sum, x) => sum + x, 0) / of.length;

/**
 * What a town amounts to, each as one number for one map. Farms at its edge,
 * which stand on dirt tracks, are left out.
 */
export function townFigures(whole: ITownMap) {
  const map: ITownMap = {
    ...whole,
    buildings: new Map(
      Array.from(whole.buildings).filter(([, cells]) =>
        cells.some((i) =>
          whole.board.near[i]!.some(
            (n) =>
              whole.roadLevel(n) === ROAD_LEVEL_PAVED ||
              whole.is(n, TerrainType.Bridge, TerrainType.Pavement),
          ),
        ),
      ),
    ),
  };
  const { board, buildings, all, isRoad, is, floors } = map;
  const middle = middleOf(map);
  const houses = Array.from(buildings.values()).flat();
  const reach = Math.max(...houses.map((i) => hexGap(board, i, middle)));
  const ring = (low: number, high: number) =>
    all.filter((i) => {
      const far = hexGap(board, i, middle) / reach;
      return far > low && far <= high;
    });
  const built = (hexes: readonly number[]) =>
    hexes.filter((i) => is(i, TerrainType.Building));
  const inner = ring(-1, 1 / 3);
  const outer = ring(2 / 3, 1);
  const paved = (i: number) => isRoad(i) || is(i, TerrainType.Pavement);
  /** Share of the hexes beside a street that have a house. */
  const density = (hexes: readonly number[]) => {
    const lots = hexes.filter(
      (i) =>
        !paved(i) &&
        !is(i, TerrainType.Water) &&
        board.near[i]!.some((n) => paved(n)),
    );
    return lots.length > 0 ? built(lots).length / lots.length : 0;
  };
  return {
    houses: houses.length,
    size: houses.length / buildings.size,
    onStreet: mean(
      Array.from(buildings.values(), (cells) =>
        cells.some((i) => board.near[i]!.some(paved)) ? 1 : 0,
      ),
    ),
    forks: all.filter(
      (i) => isRoad(i) && board.near[i]!.filter(isRoad).length > 2,
    ).length,
    denser: density(inner) - density(outer),
    taller: mean(built(inner).map(floors)) - mean(built(outer).map(floors)),
    square: parts(board, (i) => is(i, TerrainType.Pavement)).some(
      (part) => part.length > 2,
    )
      ? 1
      : 0,
    offCentre: hexGap(board, middle, board.at(0, 0)) / board.radius,
  };
}
