/** What every map with a village or farmland keeps to. */
import type { IBattlefield } from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { stepsOn } from '../crossing';
import { parts } from '../draft';
import { guaranteeFaults } from '../guarantees';
import { type ITownMap, madeMap, readTown, TOWN_SITES } from './townMap';

const {
  Building,
  Bridge,
  HeavyWoods,
  LightWoods,
  Pavement,
  PlantedField,
  Water,
} = TerrainType;

/** The name of a site in a list of faults. */
export const nameOf = (site: ISiteProfile, seed: number): string =>
  `${site.climate} ${site.landform} ${site.water} ${seed}`;

/** Hexes wheels reach on road, bridge and paved ground from the south edge. */
export function network({ hexes }: IBattlefield, map: ITownMap): Set<number> {
  const { board, all, isRoad, is } = map;
  const steps = stepsOn(hexes, board.size, 'wheeled');
  const isWay = (i: number) => i >= 0 && (isRoad(i) || is(i, Pavement));
  const reached = new Set(
    all.filter((i) => board.r[i] === board.radius && isWay(i)),
  );
  for (const i of reached)
    for (let k = 0; k < 6; k++) {
      const n = board.beside[i * 6 + k]!;
      if (steps[i * 6 + k] && isWay(n)) reached.add(n);
    }
  return reached;
}

/** The blocks of crops: fields touch no other field. */
export const cropsOf = ({ board, is }: ITownMap): number[][] =>
  parts(board, (i) => is(i, PlantedField));

/** Everything wrong with the buildings, roads and fields of one map, in words. */
export function countryWrongs(made: IBattlefield): string[] {
  const map = readTown(made);
  const { board, all, level, is, isRoad, buildings } = map;
  const { radius } = made.recipe;
  const out = guaranteeFaults(made.hexes, board.size).map(({ text }) => text);
  const onRow = (i: number) => Math.abs(board.r[i]!) === board.rows.south;
  const ways = network(made, map);
  if (!Array.from(ways).some((i) => board.r[i] === -radius))
    out.push('no way for wheels from edge to edge');
  for (const i of all) {
    if (is(i, Building) && (onRow(i) || is(i, Water) || isRoad(i)))
      out.push(`building in the way at ${i}`);
    if (!is(i, PlantedField)) continue;
    if (onRow(i)) out.push(`field on a start row at ${i}`);
    if (is(i, Water, Building, Bridge) || isRoad(i))
      out.push(`field on something else at ${i}`);
  }
  for (const cells of buildings.values()) {
    if (cells.some((i) => level[i] !== level[cells[0]!]))
      out.push(`building on two levels at ${cells[0]}`);
    if (!cells.some((i) => board.near[i]!.some((n) => ways.has(n))))
      out.push(`building without a road at ${cells[0]}`);
  }
  for (const field of cropsOf(map)) {
    const heights = field.map((i) => level[i]!);
    if (Math.max(...heights) - Math.min(...heights) > 1)
      out.push(`field over a bank at ${field[0]}`);
    if (field.length < 8 || field.length > 25)
      out.push(`field of ${field.length} hexes at ${field[0]}`);
  }
  if (map.triangles > 0) out.push('three road hexes side by side');
  for (const { coordinate, features } of made.hexes)
    for (const { fuelTankMagnitude } of features)
      if (fuelTankMagnitude !== undefined) {
        const off = Math.abs(Math.abs(coordinate.r) - board.rows.south);
        if (off < 3) out.push(`tank ${off} rows from a start row`);
        if (fuelTankMagnitude !== 20) out.push('a large tank');
      }
  return out;
}

/**
 * The vehicles that reach fewer than 15 hexes from a start hex without going
 * through a building, each as its way of moving and the hex.
 */
export function shutStarts(made: IBattlefield): string[] {
  const { radius } = made.recipe;
  const { board, all, is } = readTown(made);
  return (['wheeled', 'hover', 'tracked'] as const).flatMap((move) => {
    const steps = stepsOn(made.hexes, board.size, move);
    return all
      .filter((i) => {
        if (Math.abs(board.r[i]!) !== board.rows.south) return false;
        if (is(i, Water, LightWoods, HeavyWoods)) return false;
        const seen = new Set([i]);
        for (const at of seen)
          for (let k = 0; k < 6; k++)
            if (steps[at * 6 + k]) seen.add(board.beside[at * 6 + k]!);
        return seen.size < 15;
      })
      .map((i) => `${move} ${i}`);
  });
}

/** What is wrong over all offered sites, and how many had no such place. */
export function surveyed(
  settlement: 'village' | 'farmland',
  radius: 5 | 8 | 12 | 17,
  seeds: number,
) {
  const found: string[] = [];
  const shutIn: string[] = [];
  const stuck: string[] = [];
  let maps = 0;
  let dropped = 0;
  let twins = 0;
  for (const site of TOWN_SITES)
    for (let seed = 1; seed <= seeds; seed++) {
      const made = madeMap({ ...site, settlement }, seed, radius);
      maps++;
      if (made.settlementDropped) {
        dropped++;
        continue;
      }
      found.push(
        ...countryWrongs(made).map((what) => `${nameOf(site, seed)}: ${what}`),
      );
      const pockets = shutStarts(made);
      if (seed > 3 && pockets.length === 0) continue;
      const bare = madeMap(site, seed, radius);
      // Another try is another ground.
      if (bare.tries !== made.tries) continue;
      const known = shutStarts(bare);
      for (const pocket of pockets)
        if (!known.includes(pocket))
          stuck.push(`${nameOf(site, seed)}: ${pocket}`);
      if (seed > 3) continue;
      twins++;
      const before = readTown(bare).shut;
      for (const i of readTown(made).shut)
        if (!before.includes(i)) shutIn.push(`${nameOf(site, seed)}: ${i}`);
    }
  return { found, shutIn, stuck, maps, dropped, twins };
}

/** Share of the dry hexes of a map that bear a crop. */
export const cropShare = (map: ITownMap): number =>
  map.all.filter((i) => map.is(i, PlantedField)).length /
  map.all.filter((i) => !map.is(i, Water)).length;
