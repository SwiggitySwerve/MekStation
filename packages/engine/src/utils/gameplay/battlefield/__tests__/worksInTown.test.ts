/** Field works beside a town: they leave it alone and shut nobody in. */
import type { IWorksRequest } from '@/types/battlefield/Battlefield';
import type { Landform, Settlement } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { DRY, hexesOf, range } from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { joinRows, openLanes } from '../lanes';
import { mixSeed } from '../mixSeed';
import { worksRefusal } from '../pairs';
import { layOutSettlement } from '../settlement';
import { pocketsOf } from '../settlement/pockets';
import { newWork, Use } from '../settlement/site';
import { layWorks } from '../works';
import { frontOf, mayBuild } from '../worksLine';
import { TRIAL_SITES } from './trialSites';

const TOWN = { ...TRIAL_SITES.plain!.river!, settlement: 'town' } as const;
const WOODS = [TerrainType.LightWoods, TerrainType.HeavyWoods];
const SEEDS = range(30).map((k) => k + 1);

const townOf = (seed: number, radius: number) => {
  const stream = (step: number) =>
    new SeededRandom(mixSeed(mixSeed(seed, 0), step));
  const draft = makeGround(
    TOWN,
    hexagonOf(radius),
    new SeededRandom(mixSeed(seed, 0)),
  );
  openLanes(draft);
  joinRows(draft);
  const work = newWork(draft, stream(0x5e7));
  layOutSettlement(work);
  return { work, random: stream(0x3a7) };
};

it.each([8, 12])(
  'leave streets and houses as they are, radius %i',
  (radius) => {
    let laid = 0;
    for (const seed of SEEDS)
      for (const holder of ['north', 'south'] as const) {
        const { work, random } = townOf(seed, radius);
        const before = hexesOf(work.draft);
        const ground = pocketsOf(work);
        const shut = range(before.length).map((i) => ground.holds(i));
        const works = layWorks(work, { kind: 'ramparts', holder }, random);
        if (!works) continue;
        laid++;
        const own = new Set([...works.ramparts, ...works.bunkers]);
        const after = hexesOf(work.draft);
        const at = `${seed} ${holder}`;
        expect({
          at,
          moved: range(before.length).filter(
            (i) =>
              !own.has(i) &&
              JSON.stringify(after[i]) !== JSON.stringify(before[i]),
          ),
          onTown: Array.from(own).filter((i) =>
            before[i]!.features.some(({ type }) =>
              [
                TerrainType.Building,
                TerrainType.Pavement,
                TerrainType.Road,
                TerrainType.Bridge,
              ].includes(type),
            ),
          ),
          gapInHouse: works.gaps.filter((i) =>
            before[i]!.features.some(
              ({ type }) => type === TerrainType.Building,
            ),
          ),
        }).toEqual({ at, moved: [], onTown: [], gapInHouse: [] });
        const now = pocketsOf(work);
        expect({
          at,
          // Open dry ground, where any vehicle can stand.
          shutIn: works.bunkers
            .flatMap((i) => work.draft.board.near[i]!)
            .filter(
              (i) =>
                work.draft.depth[i] === DRY &&
                !after[i]!.features.some(({ type }) => WOODS.includes(type)) &&
                !own.has(i) &&
                !shut[i] &&
                now.holds(i),
            ),
        }).toEqual({ at, shutIn: [] });
      }
    expect(laid).toBeGreaterThan(0);
  },
);

it('take a house for no way through the line, and a street for one', () => {
  const { work } = townOf(1, 12);
  const front = frontOf(work, 'south');
  const used = (kind: Use) =>
    range(work.use.length).filter((i) => work.use[i] === kind);
  const houses = used(Use.Building);
  // A ford is water, so nothing is built on it in any case.
  const streets = used(Use.Road).filter((i) => work.draft.built.has(i));
  expect(houses.length).toBeGreaterThan(0);
  expect(streets.length).toBeGreaterThan(0);
  expect(houses.filter((i) => front.kept.has(i) || mayBuild(front, i))).toEqual(
    [],
  );
  const gardens = Array.from(work.draft.built.keys()).filter(
    (i) => work.use[i] === Use.Free,
  );
  expect(gardens.length).toBeGreaterThan(0);
  expect(
    gardens.filter(
      (i) => front.kept.has(i) && !work.draft.lanes.flat().includes(i),
    ),
  ).toEqual([]);
  expect(
    streets.filter((i) => !front.kept.has(i) || mayBuild(front, i)),
  ).toEqual([]);
});

it('need more room beside some settlements, and say so', () => {
  const refusal = (
    settlement: Settlement,
    landform: Landform,
    radius: number,
  ) => worksRefusal({ landform, settlement }, hexagonOf(radius));
  expect(refusal('town', 'valley', 8)).toBe(
    'Ramparts in a valley with a town need a map of radius 12 or more.',
  );
  expect(refusal('farmland', 'hills', 8)).toBe(
    'Ramparts on hills with farmland need a map of radius 12 or more.',
  );
  // Too small for the landform by itself.
  expect(refusal('town', 'valley', 5)).toBe(
    'Ramparts in a valley need a map of radius 12 or more.',
  );
  expect(refusal('town', 'valley', 12)).toBeUndefined();
  expect(refusal('village', 'hills', 8)).toBeUndefined();
  expect(refusal('town', 'plain', 5)).toBeUndefined();
  const site = { ...TRIAL_SITES.valley!.river!, settlement: 'town' } as const;
  const works = { kind: 'ramparts', holder: 'south' } as const;
  expect(
    generateBattlefield({ site, seed: 1, radius: 8, works }),
  ).toMatchObject({
    ok: false,
    faults: [{ guarantee: 'board_format', text: refusal('town', 'valley', 8) }],
  });
});

it('come on one map with a town, and keep every guarantee', () => {
  let both = 0;
  for (const seed of SEEDS) {
    const result = generateBattlefield({
      site: TOWN,
      seed,
      radius: 12,
      works: { kind: 'ramparts', holder: 'south' },
    });
    if (!result.ok) throw new Error(JSON.stringify(result.faults));
    const { hexes, works, settlementDropped } = result.battlefield;
    expect(guaranteeFaults(hexes, hexagonOf(12))).toEqual([]);
    if (works && !settlementDropped) both++;
  }
  expect(both).toBeGreaterThan(SEEDS.length / 2);
});

it('dig trenches off the streets and lots, and change nothing else', () => {
  let dug = 0;
  for (const settlement of ['town', 'village', 'farmland'] as const)
    for (const seed of SEEDS.slice(0, 8)) {
      const mapOf = (kind: IWorksRequest['kind']) => {
        const result = generateBattlefield({
          site: { ...TOWN, settlement },
          seed,
          radius: 12,
          works: { kind, holder: 'south' },
        });
        if (!result.ok) throw new Error(JSON.stringify(result.faults));
        return result.battlefield;
      };
      const plain = mapOf('ramparts');
      const trenched = mapOf('ramparts_and_trenches');
      const isTrench = (i: number) =>
        trenched.hexes[i]!.features.some(
          ({ type }) => type === TerrainType.Trench,
        );
      const trenches = range(plain.hexes.length).filter(isTrench);
      dug += trenches.length;
      const at = `${settlement} ${seed}`;
      expect({
        at,
        tries: trenched.tries,
        works: trenched.works,
        others: trenched.hexes.filter((_, i) => !isTrench(i)),
        heights: trenches.map((i) => trenched.hexes[i]!.elevation),
        onTown: trenches.filter((i) =>
          plain.hexes[i]!.features.some(({ type }) =>
            [
              TerrainType.Building,
              TerrainType.Pavement,
              TerrainType.Road,
              TerrainType.Bridge,
              TerrainType.Rampart,
            ].includes(type),
          ),
        ),
        alone: trenches.filter((i) => trenched.hexes[i]!.features.length > 1),
      }).toEqual({
        at,
        tries: plain.tries,
        works: plain.works,
        others: plain.hexes.filter((_, i) => !isTrench(i)),
        heights: trenches.map((i) => plain.hexes[i]!.elevation),
        onTown: [],
        alone: [],
      });
      expect(guaranteeFaults(trenched.hexes, hexagonOf(12))).toEqual([]);
    }
  expect(dug).toBeGreaterThan(0);
});
