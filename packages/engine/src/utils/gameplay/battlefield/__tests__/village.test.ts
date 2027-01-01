/** Villages: the rules they keep and what makes them no small town. */
import { createHash } from 'node:crypto';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

import { hexGap } from '../board';
import { siteProfile } from '../climate';
import { startRowsOf } from '../crossing';
import { leastCottages } from '../settlement/village';
import { cropShare, network, surveyed } from './countryRules';
import { madeMap, middleOf, readTown, TOWN_SITES } from './townMap';
import { TRIAL_SITES } from './trialSites';

const PLAIN = { ...TRIAL_SITES.plain!.none!, settlement: 'village' } as const;
const RIVER = { ...TRIAL_SITES.valley!.river!, settlement: 'village' } as const;
const seeds = (n: number) => Array.from({ length: n }, (_, k) => k + 1);

describe.each([5, 8, 12] as const)('a village at radius %i', (radius) => {
  const { found, shutIn, stuck, maps, dropped, twins } = surveyed(
    'village',
    radius,
    radius === 12 ? 10 : 20,
  );

  it('is left out on no more than one map in twenty, and never from radius 8', () => {
    expect(maps).toBeGreaterThan(50);
    expect(dropped / maps).toBeLessThanOrEqual(radius === 5 ? 1 / 20 : 0);
  });

  it('has houses on roads, fields on free even ground and every guarantee', () => {
    expect(found).toEqual([]);
  });

  it('shuts in no ground that is open without it', () => {
    expect(twins).toBeGreaterThan(5);
    expect(shutIn).toEqual([]);
  });

  it('shuts in no vehicle that could drive away without it', () => {
    expect(stuck).toEqual([]);
  });
});

/** Hexes of houses, mean over 400 seeds: 12.7 on the plain, 10.6 in the valley; a town has 28 and 22. */
const MEAN = { low: 9, high: 16 };

describe('what makes it a village', () => {
  const maps = [PLAIN, RIVER].flatMap((site) =>
    seeds(40).map((seed) => readTown(madeMap(site, seed, 8))),
  );
  const houses = maps.map((map) => Array.from(map.buildings.values()).flat());

  it('has houses enough, and far fewer than a town', () => {
    for (const of of houses)
      expect(of.length).toBeGreaterThanOrEqual(leastCottages(8));
    const mean = houses.reduce((sum, of) => sum + of.length, 0) / houses.length;
    expect(mean).toBeGreaterThan(MEAN.low);
    expect(mean).toBeLessThan(MEAN.high);
  });

  it('has one tallest building, within two hexes of its midst', () => {
    const far: number[] = [];
    for (const map of maps) {
      const { buildings, floors, board } = map;
      const middle = middleOf(map);
      const top = Math.max(
        ...Array.from(buildings.values(), ([i]) => floors(i!)),
      );
      const tallest = Array.from(buildings.values()).filter(
        ([i]) => floors(i!) === top,
      );
      expect(tallest).toHaveLength(1);
      expect(top).toBeLessThanOrEqual(3);
      far.push(Math.min(...tallest[0]!.map((i) => hexGap(board, i, middle))));
    }
    expect(Math.max(...far)).toBeLessThanOrEqual(2);
  });

  it('lies on dirt or gravel, not on pavement', () => {
    for (const map of maps)
      expect(map.all.filter((i) => map.roadLevel(i) === 1)).toEqual([]);
  });

  it('joins both banks of a river', () => {
    let joined = 0;
    for (const seed of seeds(20)) {
      const made = madeMap(RIVER, seed, 8);
      const map = readTown(made);
      const ways = network(made, map);
      const wet = map.all.filter(
        (i) => ways.has(i) && map.is(i, TerrainType.Water),
      );
      if (wet.length > 0) joined++;
    }
    expect(joined).toBe(20);
  });
});

it('has no fields where the ground is frozen, and round ones where it is dry', () => {
  const shares = (climate: 'frozen' | 'cold' | 'dry') =>
    seeds(12).map((seed) => {
      const site = siteProfile(
        undefined,
        seed,
        { climate, landform: 'plain', settlement: 'village' },
        12,
      );
      return cropShare(readTown(madeMap(site, seed, 12)));
    });
  expect(shares('frozen')).toEqual(seeds(12).map(() => 0));
  expect(shares('cold')).toEqual(seeds(12).map(() => 0));
  expect(shares('dry').filter((share) => share > 0).length).toBeGreaterThan(8);
});

it.each(['player', 'opponent'] as const)(
  'lets a convoy of the %s through, and hidden forces start free of it',
  (convoy) => {
    for (const seed of seeds(8)) {
      const rows = startRowsOf(hexagonOf(12), hiddenDeployRow(12));
      const made = madeMap(RIVER, seed, 12, { rows, convoy });
      expect(made.settlementDropped).toBe(false);
      const { buildings, board, all, is } = readTown(made);
      for (const i of Array.from(buildings.values()).flat())
        expect(Math.abs(board.r[i]!)).toBeLessThan(rows.south);
      for (const i of all)
        if (Math.abs(board.r[i]!) === rows.south)
          expect(is(i, TerrainType.PlantedField)).toBe(false);
    }
  },
);

it('gives the same village for the same seed', () => {
  const hashes = TOWN_SITES.flatMap((site) =>
    ([8, 12] as const).flatMap((radius) =>
      [1, 2].map((seed) => {
        const { hexes } = madeMap(
          { ...site, settlement: 'village' },
          seed,
          radius,
        );
        const hash = createHash('sha256').update(JSON.stringify(hexes));
        return `${site.landform} ${site.water} ${radius} ${seed} ${hash.digest('hex').slice(0, 16)}`;
      }),
    ),
  );
  expect(hashes).toMatchInlineSnapshot(`
[
  "plain none 8 1 d227e10cfbe6a2cf",
  "plain none 8 2 f755ac59b95832c4",
  "plain none 12 1 0d9edea7ee7d379d",
  "plain none 12 2 ffb6743bc7d86e01",
  "plain river 8 1 9a99203603a7b549",
  "plain river 8 2 103509b48663cb7f",
  "plain river 12 1 8d877b10faa20c15",
  "plain river 12 2 494b5d72adc357b5",
  "plain lake 8 1 e8f9686b05b76a17",
  "plain lake 8 2 1e7f1440c8cf4044",
  "plain lake 12 1 b0a9eb87bbf0e6af",
  "plain lake 12 2 8a232318e337c5c8",
  "hills none 8 1 e01446a71e382921",
  "hills none 8 2 ca1244196c8b48b2",
  "hills none 12 1 20b3f002f85f7561",
  "hills none 12 2 1bff0e2ea8c0d82b",
  "hills river 8 1 f29e74d8a0c138e4",
  "hills river 8 2 a7331f1d934ef7c0",
  "hills river 12 1 1fda0f3846d3a2a3",
  "hills river 12 2 9554ef82fa6b500e",
  "hills lake 8 1 496416c171c1e571",
  "hills lake 8 2 9fce424dc9f80fb4",
  "hills lake 12 1 1a958c61b7344a6c",
  "hills lake 12 2 8c048097217facb7",
  "valley river 8 1 9c4033776d8739b9",
  "valley river 8 2 7ffb216a85f2c7e9",
  "valley river 12 1 caf4df753c61e6f8",
  "valley river 12 2 1a1250040d14c836",
]
`);
});
