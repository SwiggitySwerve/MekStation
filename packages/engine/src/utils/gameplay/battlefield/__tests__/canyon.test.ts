/** The canyon: a narrow floor between cliffs, with ravines that lead out. */
import { createHash } from 'node:crypto';

import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type { ISiteProfile, SiteWater } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { spreadFrom } from '../board';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  parts,
  wetHexes,
} from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { joinRows, openLanes } from '../lanes';
import { waterFaults } from '../water';
import { TRIAL_SITES } from './trialSites';

const WATERS = ['dry_bed', 'river'] as const;
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const siteOf = (water: SiteWater): ISiteProfile => TRIAL_SITES.canyon![water]!;

const made = new Map<string, IBattlefieldDraft[]>();

/** Seeds 1 to 40 as a try finishes them: the ground, then the lanes. */
const mapsOf = (water: SiteWater, radius: number): IBattlefieldDraft[] => {
  const key = `${water} ${radius}`;
  const known =
    made.get(key) ??
    SEEDS.map((seed) => {
      const random = new SeededRandom(seed);
      const draft = makeGround(siteOf(water), hexagonOf(radius), random);
      openLanes(draft);
      joinRows(draft);
      return draft;
    });
  made.set(key, known);
  return known;
};

const range = ({ board }: IBattlefieldDraft): number[] =>
  Array.from({ length: board.count }, (_, i) => i);

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Levels of each hex above the canyon floor at the nearest hex of the course. */
const aboveFloor = ({ board, level, rivers }: IBattlefieldDraft): number[] => {
  const line = rivers[0]!;
  const { owner } = spreadFrom(board, line);
  return Array.from(
    { length: board.count },
    (_, i) => level[i]! - level[line[owner[i]!]!]!,
  );
};

/** Pairs of neighbours `steps` levels or more apart, which no 'Mech climbs. */
const cliffs = (draft: IBattlefieldDraft, steps = 3): number =>
  range(draft).reduce(
    (sum, i) =>
      sum +
      draft.board.near[i]!.filter(
        (j) => j > i && Math.abs(draft.level[i]! - draft.level[j]!) >= steps,
      ).length,
    0,
  );

/** A hex this many levels above the floor is on the plateau, not on a ledge. */
const PLATEAU = 4;
/** A hex at most this many levels above the floor is on it. */
const FLOOR = 1;

/**
 * The ways out of each of the two banks that are not one another: the groups of
 * touching slope hexes, walked by steps of one level, that lead from the floor
 * to the plateau. Two routes through one ravine are one.
 */
const ravines = (draft: IBattlefieldDraft): number[] => {
  const { board, level, rivers } = draft;
  const line = new Set(rivers[0]!);
  const height = aboveFloor(draft);
  const banks = parts(board, (i) => !line.has(i))
    .toSorted((x, y) => y.length - x.length)
    .slice(0, 2);
  const step = (i: number, j: number) => Math.abs(level[i]! - level[j]!) <= 1;
  const slope = (i: number) => height[i]! > FLOOR && height[i]! < PLATEAU;
  return banks.map((bank) => {
    const left = new Set(bank.filter(slope));
    let ways = 0;
    for (const start of left) {
      const group = [start];
      left.delete(start);
      for (const at of group)
        for (const n of board.near[at]!)
          if (left.has(n) && step(at, n)) {
            left.delete(n);
            group.push(n);
          }
      const touches = (is: (i: number) => boolean) =>
        group.some((i) => board.near[i]!.some((n) => step(i, n) && is(n)));
      if (
        touches((n) => height[n]! <= FLOOR) &&
        touches((n) => height[n]! >= PLATEAU)
      )
        ways++;
    }
    return ways;
  });
};

/** Plateau hexes reached from the floor by steps of one level. */
const reached = (draft: IBattlefieldDraft): number => {
  const { board, level } = draft;
  const height = aboveFloor(draft);
  const found = new Set(draft.rivers[0]!);
  for (const at of found)
    for (const n of board.near[at]!)
      if (Math.abs(level[at]! - level[n]!) <= 1) found.add(n);
  return Array.from(found).filter((i) => height[i]! >= PLATEAU).length;
};

const edgeToEdge = (draft: IBattlefieldDraft): boolean => {
  const line = draft.rivers[0]!;
  return draft.board.onEdge[line[0]!]! && draft.board.onEdge[line.at(-1)!]!;
};

describe.each(SUPPORTED_MAP_RADII)('radius %i', (radius) => {
  it.each(WATERS)('keeps its walls as cliffs, water %s', (water) => {
    expect(
      Math.min(...mapsOf(water, radius).map((d) => cliffs(d))),
    ).toBeGreaterThanOrEqual(radius === 5 ? 10 : 2 * radius);
  });

  it.each(WATERS)('has two ravines on each bank, water %s', (water) => {
    const few = mapsOf(water, radius).flatMap((draft, at) => {
      const ways = ravines(draft);
      return ways.length === 2 && Math.min(...ways) >= 2
        ? []
        : [{ seed: at + 1, ways }];
    });
    expect(few).toEqual([]);
  });

  it.each(WATERS)('leads up to the plateau, water %s', (water) => {
    expect(
      Math.min(...mapsOf(water, radius).map(reached)),
    ).toBeGreaterThanOrEqual(10);
  });

  it('has a dry bed from edge to edge, of sand and rough, without trees', () => {
    let bed = 0;
    let stony = 0;
    for (const draft of mapsOf('dry_bed', radius)) {
      const hexes = hexesOf(draft);
      expect(wetHexes(draft)).toEqual([]);
      expect(edgeToEdge(draft)).toBe(true);
      expect(draft.rivers[0]!.filter((i) => !draft.bed[i])).toEqual([]);
      for (const i of range(draft).filter((n) => draft.bed[n])) {
        expect(draft.woods[i]).toBe(0);
        bed++;
        if (
          hexes[i]!.features.some(
            ({ type }) =>
              type === TerrainType.Sand || type === TerrainType.Rough,
          )
        )
          stony++;
      }
    }
    expect(stony / bed).toBeGreaterThanOrEqual(0.95);
  });

  it('has a river from edge to edge with a ford', () => {
    for (const draft of mapsOf('river', radius)) {
      expect(edgeToEdge(draft)).toBe(true);
      expect(draft.rivers[0]!.filter((i) => draft.depth[i] === DRY)).toEqual(
        [],
      );
      expect(waterFaults(draft)).toEqual([]);
      if (radius >= 8) expect(draft.fords.size).toBeGreaterThan(0);
    }
  });

  it.each(WATERS)('gives trees their share, water %s', (water) => {
    for (const seed of SEEDS) {
      const draft = makeGround(
        siteOf(water),
        hexagonOf(radius),
        new SeededRandom(seed),
      );
      const land = range(draft).filter(
        (i) => draft.depth[i] === DRY && !draft.bed[i],
      );
      const wooded = land.filter((i) => draft.woods[i]! > 0).length;
      expect(
        Math.abs(wooded / land.length - siteOf(water).vegetation),
      ).toBeLessThanOrEqual(0.1);
    }
  });

  it.each(WATERS)('makes maps without a fault, water %s', (water) => {
    for (const seed of SEEDS) {
      const site = siteOf(water);
      const result = generateBattlefield({ site, seed, radius });
      const faults = result.ok
        ? guaranteeFaults(result.battlefield.hexes, hexagonOf(radius))
        : result.faults;
      expect({ seed, faults }).toEqual({ seed, faults: [] });
    }
  });
});

it('is offered dry first, then with a river', () => {
  expect(Object.keys(TRIAL_SITES.canyon!)).toEqual(WATERS);
});

// The first canyon drawn for seed 237 leaves a bank without its two ravines.
it('draws a canyon anew for a bank without room for its ravines', () => {
  const draft = makeGround(
    siteOf('river'),
    hexagonOf(5),
    new SeededRandom(237),
  );
  openLanes(draft);
  joinRows(draft);
  expect(Math.min(...ravines(draft))).toBeGreaterThanOrEqual(2);
});

// With trees on its start rows, no try of this one leaves wheels their room.
it('has the same ravines as ever on the smallest board, 3 hexes apart', () => {
  const made = generateBattlefield({
    site: siteOf('dry_bed'),
    seed: 1,
    radius: 5,
  });
  const hexes = made.ok && JSON.stringify(made.battlefield.hexes);
  expect(createHash('sha256').update(String(hexes)).digest('hex')).toMatch(
    /^5e9769df/,
  );
});

it('keeps trees off the start rows of the smallest board', () => {
  const site = siteOf('river');
  expect(generateBattlefield({ site, seed: 537, radius: 5 }).ok).toBe(true);
});

type Limits = readonly [number, number];

/*
 * What makes a canyon a canyon and not a valley, as the mean of 40 seeds at
 * radius 12. The limits come from 400 seeds (the means of ten runs of 40),
 * widened a little.
 */
describe('on average, at radius 12', () => {
  const measured = (
    water: SiteWater,
    value: (draft: IBattlefieldDraft) => number,
  ): number => mean(mapsOf(water, 12).map(value));
  const within = (value: number, [low, high]: Limits) => {
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  };
  const share = (draft: IBattlefieldDraft, is: (h: number) => boolean) =>
    aboveFloor(draft).filter(is).length / draft.board.count;

  it.each(WATERS)('has a narrow floor, water %s', (water) => {
    within(
      measured(water, (d) => share(d, (h) => h <= FLOOR)),
      FLOOR_SHARE,
    );
  });

  it.each(WATERS)('is mostly high plateau, water %s', (water) => {
    within(
      measured(water, (d) => share(d, (h) => h >= PLATEAU)),
      PLATEAU_SHARE,
    );
  });

  it.each(WATERS)('has long walls of cliff, water %s', (water) => {
    within(
      measured(water, (d) => cliffs(d)),
      CLIFF_PAIRS,
    );
  });

  // A road is one hex wide and of one ground; a bed is neither.
  it('has a dry bed that is wider than a road, with stones in its sand', () => {
    const bed = (d: IBattlefieldDraft) => range(d).filter((i) => d.bed[i]);
    within(
      measured('dry_bed', (d) => bed(d).length / d.rivers[0]!.length),
      BED_WIDTH,
    );
    within(
      measured(
        'dry_bed',
        (d) =>
          bed(d).filter((i) => d.ground[i] === TerrainType.Rough).length /
          bed(d).length,
      ),
      BED_ROUGH,
    );
  });
});

/** Share of the hexes on the floor; 0.23 to 0.25. */
const FLOOR_SHARE: Limits = [0.21, 0.26];
/** Share of the hexes on the plateau; 0.67 to 0.69. */
const PLATEAU_SHARE: Limits = [0.64, 0.71];
/** Pairs of neighbours 3 levels or more apart; 186 to 193. */
const CLIFF_PAIRS: Limits = [170, 205];
/** Hexes of the dry bed for each hex of its course; 1.85 to 1.95. */
const BED_WIDTH: Limits = [1.6, 2.1];
/** Share of the dry bed that is rough and not sand; 0.16 to 0.22. */
const BED_ROUGH: Limits = [0.12, 0.26];

// Until step 28 is merged nobody has stored a generated map, so a step that
// changes maps on purpose updates these hashes and says why.
it.each([
  ['dry_bed', 8, [3032475094, 925642797]],
  ['dry_bed', 12, [3587689298, 2693698799]],
  ['river', 8, [148549547, 1286430874]],
  ['river', 12, [4250512941, 4094852312]],
] as const)('makes the pinned maps: %s, radius %i', (water, radius, hashes) => {
  expect(
    [1, 2].map((seed) => {
      const result = generateBattlefield({
        site: siteOf(water),
        seed,
        radius: radius as BattlefieldRadius,
      });
      return identitySeed(
        JSON.stringify(result.ok ? result.battlefield.hexes : result.faults),
      );
    }),
  ).toEqual(hashes);
});
