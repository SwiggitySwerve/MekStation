/** What every map with a town keeps to, over every site a town is offered on. */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { ROAD_LEVEL_DIRT } from '@/utils/gameplay/movement/terrainRules';

import { hexGap } from '../board';
import { guaranteeFaults } from '../guarantees';
import { leastHouses } from '../settlement/town';
import { type ITownMap, madeMap, readTown, TOWN_SITES } from './townMap';

const SEEDS = 40;
/** Seeds whose map is also compared with the one without a town. */
const TWINS = 10;

const SITES = TOWN_SITES;

/** Everything wrong with one town, in words. */
function wrongs(map: ITownMap, radius: number): string[] {
  const { board, all, level, is, isRoad, buildings } = map;
  const out: string[] = [];
  const houses = Array.from(buildings.values()).flat();
  if (houses.length < leastHouses(radius)) out.push('too few houses');
  for (const i of houses) {
    if (Math.abs(board.r[i]!) === board.rows.south) out.push('house on a row');
    if (is(i, TerrainType.Water)) out.push('house in water');
    if (isRoad(i)) out.push('house on a road');
  }
  for (const cells of buildings.values()) {
    const joined = [cells[0]!];
    for (const i of joined)
      for (const n of board.near[i]!)
        if (cells.includes(n) && !joined.includes(n)) joined.push(n);
    if (joined.length !== cells.length) out.push('split house');
    if (cells.some((i) => level[i] !== level[cells[0]!]))
      out.push('house on two levels');
    if (
      !cells.some((i) =>
        board.near[i]!.some((n) => isRoad(n) || is(n, TerrainType.Pavement)),
      )
    )
      out.push('house without a street');
  }
  const roads = all.filter(isRoad);
  for (const i of roads)
    for (const n of board.near[i]!)
      if (isRoad(n) && Math.abs(level[i]! - level[n]!) > 1)
        out.push('steep road');
  for (const end of [-radius, radius])
    if (!roads.some((i) => board.r[i] === end)) out.push(`no road to ${end}`);
  if (map.triangles > 0) out.push('three road hexes side by side');
  return out;
}

/** The tests of the towns of one radius. */
export const townsAt = (radius: BattlefieldRadius) =>
  describe(`a town at radius ${radius}`, () => {
    const twinWrongs: string[] = [];
    const found: string[] = [];
    const shutIn: string[] = [];
    let maps = 0;
    let bridges = 0;
    let rivers = 0;
    let dropped = 0;
    let twins = 0;
    let warned = 0;

    beforeAll(() => {
      for (const site of SITES)
        for (let seed = 1; seed <= SEEDS; seed++) {
          const name = `${site.landform} ${site.water} ${seed}`;
          const made = madeMap({ ...site, settlement: 'town' }, seed, radius);
          maps++;
          if (made.warnings.length > 0) warned++;
          if (made.settlementDropped) {
            dropped++;
            continue;
          }
          const map = readTown(made);
          const { board, all, is, isRoad, level } = map;
          found.push(
            ...[
              ...wrongs(map, radius),
              ...guaranteeFaults(made.hexes, hexagonOf(radius)).map(
                ({ text }) => text,
              ),
            ].map((what) => `${name}: ${what}`),
          );
          if (site.water === 'river') {
            rivers++;
            if (all.some((i) => is(i, TerrainType.Bridge))) bridges++;
          }
          if (seed > TWINS) continue;
          const bare = madeMap(site, seed, radius);
          const twin = readTown(bare);
          // Another try is another ground.
          if (bare.tries !== made.tries) continue;
          twins++;
          for (const i of map.shut)
            if (!twin.shut.includes(i)) shutIn.push(`${name}: ${i}`);
          const middle = Array.from(map.buildings.values()).flat();
          const off = all.filter((i) => !isRoad(i));
          const shift = level[off[0]!]! - twin.level[off[0]!]!;
          const depth = (of: typeof made, i: number) =>
            of.hexes[i]!.features.find(({ type }) => type === TerrainType.Water)
              ?.level;
          const woods = (of: typeof made, i: number) =>
            JSON.stringify(
              of.hexes[i]!.features.filter(({ type }) =>
                type.includes('woods'),
              ),
            );
          for (const i of all) {
            // The dirt track of a farm may ford a shallow.
            const track = map.roadLevel(i) === ROAD_LEVEL_DIRT;
            if (!track && depth(made, i) !== depth(bare, i))
              twinWrongs.push(`${name}: water moved at ${i}`);
            if (isRoad(i)) continue;
            if (level[i]! - twin.level[i]! !== shift)
              twinWrongs.push(`${name}: ground moved at ${i}`);
            // Gardens and cleared ground lie beside a house, street or square.
            const outside = middle.every((h) => hexGap(board, i, h) > 3);
            const farmed = [i, ...board.near[i]!].some(
              (n) => isRoad(n) || is(n, TerrainType.PlantedField),
            );
            // Fallow ground and orchards show no crop; only large towns have them.
            if (outside && radius < 12 && woods(made, i) !== woods(bare, i))
              if (!farmed) twinWrongs.push(`${name}: trees moved at ${i}`);
          }
        }
    });

    it('is left out on no more than one map in twenty', () => {
      expect(maps).toBe(SITES.length * SEEDS);
      expect(dropped / maps).toBeLessThanOrEqual(radius === 5 ? 1 / 20 : 0);
    });

    it('has houses on streets that lead to both edges, and every guarantee', () => {
      expect(found).toEqual([]);
    });

    it('favours neither side', () => {
      // Without the further tries for a fair town 5 to 13 in 100 do.
      expect(warned / maps).toBeLessThanOrEqual(0.02);
    });

    it('has a bridge where it stands at a river', () => {
      expect(rivers).toBeGreaterThan(0);
      expect(bridges / rivers).toBeGreaterThanOrEqual(radius === 5 ? 0.9 : 1);
    });

    it('shuts in no ground that is open without it', () => {
      expect(twins).toBeGreaterThan((SITES.length * TWINS) / 2);
      expect(shutIn).toEqual([]);
    });

    it('leaves the water, the ground off its roads and the far woods alone', () => {
      expect(twinWrongs).toEqual([]);
    });
  });
