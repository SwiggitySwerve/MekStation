/** What makes a town, and towns with a convoy, hidden forces, ice and jungle. */
import { createHash } from 'node:crypto';

import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { MissionSide } from '@/types/scenario/BattleMission';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

import { hexGap } from '../board';
import { siteProfile } from '../climate';
import { rowOfSide, startRowsOf, stepsOn } from '../crossing';
import { DRY, hexesOf, newDraft } from '../draft';
import { layOutSettlement } from '../settlement';
import { layRoad } from '../settlement/roads';
import { Use, newWork } from '../settlement/site';
import { TRIAL_SITES } from '../trialSites';
import { madeMap, readTown, townFigures } from './townMap';

const townOn = (site: ISiteProfile): ISiteProfile => ({
  ...site,
  settlement: 'town',
});
const PLAIN = townOn(TRIAL_SITES.plain!.none!);
const RIVER = townOn(TRIAL_SITES.valley!.river!);

const seeds = (n: number) => Array.from({ length: n }, (_, k) => k + 1);

// Over 400 seeds the averages are: denser 0.53, taller 0.85, 42.2 hexes of houses,
// 1.89 hexes a house, 5.64 forks, a square in 0.26, 0.25 of the radius off centre.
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
  const hashes = Object.entries(TRIAL_SITES).flatMap(([landform, waters]) =>
    Object.entries(waters!).flatMap(([water, site]) =>
      ([8, 12] as const).flatMap((radius) =>
        [1, 2].map((seed) => {
          const { hexes } = madeMap(townOn(site), seed, radius);
          const hash = createHash('sha256').update(JSON.stringify(hexes));
          return `${landform} ${water} ${radius} ${seed} ${hash.digest('hex').slice(0, 16)}`;
        }),
      ),
    ),
  );
  expect(hashes).toEqual([
    'plain none 8 1 076f3b8353f72944',
    'plain none 8 2 0cdac22fcfa7e8e0',
    'plain none 12 1 ea64680598803d40',
    'plain none 12 2 86f29656d7e6b0df',
    'plain river 8 1 351cabe72d108382',
    'plain river 8 2 85c37b11d27f0f01',
    'plain river 12 1 a716cd466e25d090',
    'plain river 12 2 0917df31d2182789',
    'plain lake 8 1 c1a23448cf923be4',
    'plain lake 8 2 d5d198232f5ca954',
    'plain lake 12 1 7c57b79124e4f495',
    'plain lake 12 2 ff4fd6acfbc0cee9',
    'hills none 8 1 8457cb8c8b0db292',
    'hills none 8 2 bb42b377fdb25bbf',
    'hills none 12 1 cda7f79e8878ef1c',
    'hills none 12 2 0afae0cd14237ccd',
    'hills river 8 1 390fe05ccfe041a4',
    'hills river 8 2 0155361548b2a7f9',
    'hills river 12 1 c29f08709b001dd2',
    'hills river 12 2 ff97a868b94aa1a6',
    'hills lake 8 1 87b79b070e3c7247',
    'hills lake 8 2 e939160b356b6255',
    'hills lake 12 1 8d007aa979323739',
    'hills lake 12 2 afa7614dd32257b6',
    'valley river 8 1 fd166aa42730d70e',
    'valley river 8 2 081ecbd792dc549c',
    'valley river 12 1 13c2ca7c90170884',
    'valley river 12 2 41e7900f7c93dbc3',
  ]);
});

describe.each(['player', 'opponent'] as const)(
  'a convoy of the %s through a town',
  (attacker: MissionSide) => {
    it.each([8, 12] as const)('drives to the far edge, radius %i', (radius) => {
      // The row a battle against a convoy records.
      const rows = startRowsOf(radius, radius - 1);
      const from = rowOfSide(rows, attacker);
      for (const site of [PLAIN, RIVER])
        for (const seed of seeds(12)) {
          const made = madeMap(site, seed, radius, { rows, convoy: attacker });
          expect(made.settlementDropped).toBe(false);
          const { board, all, isRoad, buildings } = readTown(made);
          const steps = stepsOn(made.hexes, radius, 'wheeled');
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
    const rows = startRowsOf(radius, hiddenDeployRow(radius));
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
    const steps = stepsOn(made.hexes, 12, 'wheeled');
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
    newWork(newDraft(site, radius, new SeededRandom(1)), new SeededRandom(1));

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
      layOutSettlement(workOn({ ...PLAIN, settlement: 'village' })),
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
