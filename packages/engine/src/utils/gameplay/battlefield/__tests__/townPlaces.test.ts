/** What makes a town, and towns with a convoy, hidden forces, ice and jungle. */
import { createHash } from 'node:crypto';

import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { MissionSide } from '@/types/scenario/BattleMission';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

import { hexGap } from '../board';
import { siteProfile } from '../climate';
import { rowOfSide, startRowsOf, stepsOn } from '../crossing';
import { DRY, hexesOf, newDraft } from '../draft';
import { layOutSettlement } from '../settlement';
import { layRoad } from '../settlement/roads';
import { Use, newWork } from '../settlement/site';
import { madeMap, readTown, townFigures, TOWN_SITES } from './townMap';
import { TRIAL_SITES } from './trialSites';

const townOn = (site: ISiteProfile): ISiteProfile => ({
  ...site,
  settlement: 'town',
});
const PLAIN = townOn(TRIAL_SITES.plain!.none!);
const RIVER = townOn(TRIAL_SITES.valley!.river!);

const seeds = (n: number) => Array.from({ length: n }, (_, k) => k + 1);

// Over 400 seeds the averages are: denser 0.50, taller 0.84, 41.7 hexes of houses,
// 1.89 hexes a house, 5.75 forks, a square in 0.27, 0.23 of the radius off centre.
describe('what makes it a town and no scatter of houses', () => {
  const figures = seeds(100).map((seed) =>
    townFigures(readTown(madeMap(PLAIN, seed, 12))),
  );
  const average = (key: keyof (typeof figures)[number]) =>
    figures.reduce((sum, f) => sum + f[key], 0) / figures.length;

  it('is dense and tall in the middle, low and open at the edge', () => {
    expect(average('denser')).toBeGreaterThan(0.47);
    expect(average('taller')).toBeGreaterThan(0.6);
  });

  it('has houses of several hexes along streets that fork', () => {
    expect(average('houses')).toBeGreaterThan(36);
    expect(average('size')).toBeGreaterThan(1.7);
    expect(average('forks')).toBeGreaterThan(4.5);
    expect(average('onStreet')).toBe(1);
  });

  it('has a square in some places and not in others, and not always the same middle', () => {
    expect(average('square')).toBeGreaterThan(0.12);
    expect(average('square')).toBeLessThan(0.5);
    expect(average('offCentre')).toBeGreaterThan(0.12);
    expect(average('offCentre')).toBeLessThan(0.4);
  });
});

it('gives the same town for the same seed', () => {
  const hashes = TOWN_SITES.flatMap((site) =>
    ([8, 12] as const).flatMap((radius) =>
      [1, 2].map((seed) => {
        const { hexes } = madeMap(townOn(site), seed, radius);
        const hash = createHash('sha256').update(JSON.stringify(hexes));
        return `${site.landform} ${site.water} ${radius} ${seed} ${hash.digest('hex').slice(0, 16)}`;
      }),
    ),
  );
  expect(hashes).toEqual([
    'plain none 8 1 b8067a5d6fa6da02',
    'plain none 8 2 ad6f8b8ae04db339',
    'plain none 12 1 375abfe8481c2196',
    'plain none 12 2 cbccd8a3c713970d',
    'plain river 8 1 2ca458e7e806cb49',
    'plain river 8 2 42fa28f8551f9174',
    'plain river 12 1 b384f690a30b0ff9',
    'plain river 12 2 73d15c6ca6b9ee7e',
    'plain lake 8 1 3becfbeb730e7164',
    'plain lake 8 2 bc33e215aa5316fd',
    'plain lake 12 1 97e3bb97a49ad475',
    'plain lake 12 2 ff1a15d6937bec71',
    'hills none 8 1 8457cb8c8b0db292',
    'hills none 8 2 acf566bde34a1d47',
    'hills none 12 1 1afa192325f244fd',
    'hills none 12 2 4a7eca1628891fd7',
    'hills river 8 1 390fe05ccfe041a4',
    'hills river 8 2 aefce8dcbe932fe6',
    'hills river 12 1 9aa6b207299fc6cc',
    'hills river 12 2 30eaad907e9cf282',
    'hills lake 8 1 bfbd514c21153232',
    'hills lake 8 2 e939160b356b6255',
    'hills lake 12 1 b403b83d8fc57b01',
    'hills lake 12 2 6731a6762fd06be3',
    'valley river 8 1 29c8ec36736c0741',
    'valley river 8 2 e47adc74269bd97c',
    'valley river 12 1 539a1c15165ba085',
    'valley river 12 2 d0d6a7c4c373864e',
  ]);
});

describe.each(['player', 'opponent'] as const)(
  'a convoy of the %s through a town',
  (attacker: MissionSide) => {
    it('has the road it has without one', () => {
      const rows = startRowsOf(hexagonOf(8), 7);
      const needs = { rows, convoy: attacker };
      let compared = 0;
      for (const site of [PLAIN, RIVER])
        for (const seed of seeds(6)) {
          const made = madeMap(site, seed, 8, needs);
          const bare = madeMap({ ...site, settlement: 'none' }, seed, 8, needs);
          // Another try is another ground.
          if (made.tries !== bare.tries) continue;
          compared++;
          const { all, isRoad } = readTown(made);
          const before = readTown(bare);
          expect(all.filter((i) => before.isRoad(i) && !isRoad(i))).toEqual([]);
        }
      expect(compared).toBeGreaterThan(6);
    });

    it.each([8, 12] as const)('drives to the far edge, radius %i', (radius) => {
      // The row a battle against a convoy records.
      const rows = startRowsOf(hexagonOf(radius), radius - 1);
      const from = rowOfSide(rows, attacker);
      for (const site of [PLAIN, RIVER])
        for (const seed of seeds(12)) {
          const made = madeMap(site, seed, radius, { rows, convoy: attacker });
          expect(made.settlementDropped).toBe(false);
          const { board, all, isRoad, buildings } = readTown(made);
          const steps = stepsOn(made.hexes, hexagonOf(radius), 'wheeled');
          const starts = all.filter((i) => board.r[i] === from && isRoad(i));
          const reached = new Set(starts);
          for (const i of reached)
            for (let k = 0; k < 6; k++) {
              const n = board.beside[i * 6 + k]!;
              if (steps[i * 6 + k] && isRoad(n)) reached.add(n);
            }
          expect(starts.length).toBeGreaterThan(0);
          expect(
            Array.from(reached).some(
              (i) => board.r[i] === -Math.sign(from) * radius,
            ),
          ).toBe(true);
          expect(buildings.size).toBeGreaterThan(0);
        }
    });
  },
);

it('builds nothing on the start rows of hidden forces or behind them', () => {
  for (const radius of [8, 12, 17] as const) {
    const rows = startRowsOf(hexagonOf(radius), hiddenDeployRow(radius));
    for (const seed of seeds(12)) {
      const map = readTown(madeMap(RIVER, seed, radius, { rows }));
      const houses = Array.from(map.buildings.values()).flat();
      expect(houses.length).toBeGreaterThan(0);
      expect(
        houses.filter((i) => Math.abs(map.board.r[i]!) >= rows.south),
      ).toEqual([]);
      expect(map.triangles).toBe(0);
    }
  }
});

it('lets the trucks of a town cross a frozen river on its bridge', () => {
  for (const seed of seeds(15)) {
    const site = siteProfile(
      undefined,
      seed,
      {
        climate: 'frozen',
        landform: 'valley',
        water: 'frozen_river',
        settlement: 'town',
      },
      12,
    );
    const made = madeMap(site, seed, 12);
    const { board, all, isRoad, is } = readTown(made);
    const onIce = all.filter(
      (i) => isRoad(i) && is(i, TerrainType.Ice) && !is(i, TerrainType.Bridge),
    );
    expect(onIce).toEqual([]);
    const steps = stepsOn(made.hexes, hexagonOf(12), 'wheeled');
    const south = all.filter((i) => board.r[i] === 12 && isRoad(i));
    const reached = new Set(south);
    for (const i of reached)
      for (let k = 0; k < 6; k++) {
        const n = board.beside[i * 6 + k]!;
        const paved = n >= 0 && (isRoad(n) || is(n, TerrainType.Pavement));
        if (steps[i * 6 + k] && paved) reached.add(n);
      }
    expect(Array.from(reached).some((i) => board.r[i] === -12)).toBe(true);
  }
});

it('plants light woods in the gardens of a jungle town', () => {
  const site = { ...PLAIN, plants: 'jungle', vegetation: 0.7 } as const;
  let gardens = 0;
  for (const seed of seeds(10)) {
    const { hexes } = madeMap(site, seed, 12);
    gardens += hexes.filter(({ features }) =>
      features.some(({ type }) => type === TerrainType.LightWoods),
    ).length;
    expect(
      hexes.some(({ features }) =>
        features.some(({ type }) => type === TerrainType.Jungle),
      ),
    ).toBe(true);
  }
  expect(gardens).toBeGreaterThan(20);
});

describe('laying out a settlement', () => {
  const workOn = (site: ISiteProfile, radius = 8) =>
    newWork(
      newDraft(site, hexagonOf(radius), new SeededRandom(1)),
      new SeededRandom(1),
    );

  it('does nothing on a site without one', () => {
    const work = workOn({ ...PLAIN, settlement: 'none' });
    expect(layOutSettlement(work)).toEqual([]);
    expect(work.draft.built.size).toBe(0);
  });

  it('says that no streets fit where every hex is a cliff', () => {
    const work = workOn(PLAIN);
    const { board, level } = work.draft;
    for (let i = 0; i < board.count; i++)
      level[i] = 4 * ((board.q[i]! - board.r[i]! + 99) % 3);
    expect(layOutSettlement(work)).toEqual([
      {
        guarantee: 'settlement',
        text: 'No streets fit on this ground.',
      },
    ]);
  });

  it('says how many houses are missing where most ground is swamp', () => {
    const work = workOn(PLAIN);
    const { board, ground } = work.draft;
    for (let i = 0; i < board.count; i++)
      if (hexGap(board, i, board.at(0, 0)) > 1) ground[i] = TerrainType.Swamp;
    expect(layOutSettlement(work)).toEqual([
      {
        guarantee: 'settlement',
        text: expect.stringMatching(
          /^The town has [0-6] of 9 hexes of buildings\.$/,
        ),
      },
    ]);
  });

  it('says that no road leads to an edge that is closed', () => {
    const work = workOn(PLAIN);
    const { board } = work.draft;
    for (let i = 0; i < board.count; i++)
      if (board.r[i]! < -5) work.use[i] = Use.Kept;
    expect(layOutSettlement(work).map(({ text }) => text)).toEqual([
      'The town has no road to the edge behind each side.',
    ]);
  });

  it('throws for a kind without a builder and for a place under a seal', () => {
    expect(() =>
      layOutSettlement(workOn({ ...PLAIN, settlement: 'city' })),
    ).toThrow(RangeError);
    expect(() =>
      layOutSettlement(workOn({ ...PLAIN, style: 'sealed' })),
    ).toThrow(RangeError);
  });

  it('joins an older road and leaves it whole', () => {
    const work = workOn(PLAIN, 12);
    const { board, built, depth } = work.draft;
    const old = Array.from({ length: 25 }, (_, k) => board.at(0, 12 - k));
    layRoad(work, old, 1);
    expect(layOutSettlement(work)).toEqual([]);
    for (const i of old) {
      expect(built.get(i)?.[0]?.type).toBe(TerrainType.Road);
      expect(depth[i]).toBe(DRY);
    }
    expect(hexesOf(work.draft)).toHaveLength(board.count);
  });
});
