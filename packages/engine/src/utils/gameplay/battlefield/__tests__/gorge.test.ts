/** The canyon of the long and wide boards, along the battle and across it. */
import type { IBattlefield } from '@/types/battlefield/Battlefield';
import type { CanyonRuns, ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { type IBattlefieldBoard, hexGap } from '../board';
import { siteProfile } from '../climate';
import {
  type ICrossingGround,
  crossingGround,
  routesAcross,
  separateRoutes,
} from '../crossing';
import { type IBattlefieldDraft, parts, range } from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { bends } from './maps';
import { TRIAL_SITES } from './trialSites';

/** Every side canyon laid: its draft, its mouth and the level there. */
const mockLaid: {
  readonly draft: IBattlefieldDraft;
  readonly mouth: number;
  readonly level?: number;
}[] = [];
jest.mock('../shapes/ravines', () => {
  const actual =
    jest.requireActual<typeof import('../shapes/ravines')>('../shapes/ravines');
  const cutRavines: typeof actual.cutRavines = (draft, canyon, plan) =>
    actual.cutRavines(draft, canyon, {
      ...plan,
      lay: (mouth, may, wander) => {
        const ravine = plan.lay(mouth, may, wander);
        if (ravine)
          mockLaid.push({ draft, mouth, level: new Map(ravine).get(mouth) });
        return ravine;
      },
    });
  return { ...actual, cutRavines };
});

type Size = keyof typeof RECTANGLE_SIZES;
const SIZES = ['long', 'wide', 'greatLong', 'greatWide'] as const;
const WATERS = ['dry_bed', 'river'] as const;

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const seeds = (count: number) => range(count).map((n) => n + 1);

const siteOf = (
  seed: number,
  change: Partial<ISiteProfile> = {},
): ISiteProfile => ({
  ...TRIAL_SITES.canyon![WATERS[seed % 2]!]!,
  ...change,
});

interface IMade {
  readonly map: IBattlefield;
  readonly board: IBattlefieldBoard;
  readonly height: readonly number[];
  readonly ground: ICrossingGround;
}

/** The map of a seed, which must have one. */
function make(size: Size, seed: number, change?: Partial<ISiteProfile>): IMade {
  const board = RECTANGLE_SIZES[size];
  const made = generateBattlefield({
    site: siteOf(seed, change),
    seed,
    ...board,
  });
  if (!made.ok) throw new Error(made.faults[0]!.text);
  const map = made.battlefield;
  const ground = crossingGround(map.hexes, board);
  const height = map.hexes.map(({ elevation }) => elevation);
  return { map, board: ground.board, height, ground };
}

/** The bare ground of 16 seeds, before lanes. */
const groundsOf = (
  size: Size,
  change?: Partial<ISiteProfile>,
): IBattlefieldDraft[] =>
  seeds(16).map((seed) =>
    makeGround(
      siteOf(seed, { water: 'dry_bed', ...change }),
      RECTANGLE_SIZES[size],
      new SeededRandom(seed),
    ),
  );

/** Whether a hex lies between the funnels at the ends of a canyon. */
const inField = (board: IBattlefieldBoard, i: number): boolean =>
  Math.abs(board.r[i]!) < board.rows.south * 0.5;

/** The share of the hexes in the middle of the field on the floor. */
const floorShare = ({ board, level }: IBattlefieldDraft): number =>
  mean(
    range(board.count)
      .filter((i) => inField(board, i))
      .map((i) => (level[i]! <= 1 ? 1 : 0)),
  );

/**
 * Ways up from the floor of a canyon that runs across to a start row, no two of
 * them through one side canyon: after each the slopes within 3 hexes are shut.
 */
function waysUp({ ground }: IMade, side: 'north' | 'south'): number {
  const { board, elevation, moves, rows } = ground;
  const low = Math.min(...elevation) + 2;
  const steps = Float64Array.from(moves.walk.steps);
  const floor = range(board.count).filter(
    (i) => elevation[i]! <= low && Math.abs(board.r[i]!) < rows.south - 2,
  );
  const gorge = parts(board, (i) => floor.includes(i)).toSorted(
    (a, b) => b.length - a.length,
  )[0]!;
  const onFloor = new Set(gorge);
  for (let ways = 0; ; ways++) {
    // Breadth first, so the way takes the nearest side canyon left.
    const from = new Map(gorge.map((i) => [i, -1]));
    let end = -1;
    for (const at of from.keys()) {
      if (board.r[at] === rows[side]) {
        end = at;
        break;
      }
      for (let k = 0; k < 6; k++) {
        const next = board.beside[at * 6 + k]!;
        if (steps[at * 6 + k] && !from.has(next)) from.set(next, at);
      }
    }
    if (end < 0) return ways;
    let foot = end;
    while (!onFloor.has(from.get(foot)!)) foot = from.get(foot)!;
    for (let i = 0; i < board.count; i++)
      if (!onFloor.has(i) && hexGap(board, i, foot) <= 3)
        for (let k = 0; k < 6; k++) steps[i * 6 + k] = 0;
    for (let i = 0; i < board.count * 6; i++) {
      const next = board.beside[i]!;
      if (next >= 0 && !onFloor.has(next) && hexGap(board, next, foot) <= 3)
        steps[i] = 0;
    }
  }
}

describe.each(
  SIZES.flatMap((size) =>
    (['along', 'across'] as const).map((runs) => [size, runs] as const),
  ),
)('a canyon on the %s board that runs %s', (size, canyonRuns: CanyonRuns) => {
  let maps: readonly IMade[];
  beforeAll(() => {
    maps = seeds(size.startsWith('great') ? 4 : 8).map((seed) =>
      make(size, seed, {
        canyonRuns,
        ...(seed % 4 > 1 && { canyonFloor: 'wide' }),
      }),
    );
  });

  it('is made in few tries, without a fault', () => {
    expect(mean(maps.map(({ map }) => map.tries))).toBeLessThan(1.6);
    for (const { map } of maps)
      expect(guaranteeFaults(map.hexes, RECTANGLE_SIZES[size])).toEqual([]);
  });

  it('has walls that hide a walker, and no step above 4 levels', () => {
    for (const { board, height } of maps) {
      const steps = height.flatMap((h, i) =>
        board.near[i]!.map((n) => h - height[n]!),
      );
      expect(Math.max(...steps)).toBe(4);
      expect(steps.filter((step) => step >= 3).length).toBeGreaterThan(
        board.halfLong + board.halfWide,
      );
    }
  });

  it('starts nobody on a wall or in a pocket', () => {
    for (const { board, height, ground } of maps) {
      const { steps } = ground.moves.walk;
      for (const row of [board.rows.north, board.rows.south]) {
        const start = range(board.count).filter((i) => board.r[i] === row);
        const levels = start.map((i) => height[i]!).toSorted((a, b) => a - b);
        const middle = levels[(levels.length - 1) >> 1]!;
        expect(levels.at(-1)! - middle).toBeLessThanOrEqual(3);
        const other = range(board.count).filter((i) => board.r[i] === -row);
        const shut = start.filter(
          (i) =>
            ground.moves.walk.starts[row < 0 ? 'north' : 'south'].includes(i) &&
            separateRoutes(board, steps, [i], other, 1) === 0,
        );
        expect(shut).toEqual([]);
      }
    }
  });

  it('lets wheels across', () => {
    for (const { board, ground } of maps)
      expect(
        routesAcross(board, ground.moves.wheeled, 1),
      ).toBeGreaterThanOrEqual(1);
  });

  if (canyonRuns === 'across')
    it('has two ways or more up from the floor on each side', () => {
      for (const made of maps)
        for (const side of ['north', 'south'] as const)
          expect(waysUp(made, side)).toBeGreaterThanOrEqual(2);
    });
});

describe('the canyon along a long board', () => {
  const bendsOf = ({ board, rivers }: IBattlefieldDraft) =>
    bends(
      rivers[0]!.map((i) => ({ r: board.r[i]!, u: board.u[i]! })),
      3,
    ).length;

  it('winds, and more often on the great board', () => {
    const long = mean(groundsOf('long').map(bendsOf));
    expect(long).toBeGreaterThanOrEqual(1.8);
    expect(mean(groundsOf('greatLong').map(bendsOf))).toBeGreaterThan(
      long + 0.4,
    );
  });

  it('opens like a funnel to low ground on both start rows', () => {
    for (const { board, level } of groundsOf('long')) {
      const lowIn = (from: number, to: number) => {
        const hexes = range(board.count).filter((i) => {
          const r = Math.abs(board.r[i]!);
          return r >= from && r <= to;
        });
        return mean(hexes.map((i) => (level[i]! <= 2 ? 1 : 0)));
      };
      expect(lowIn(16, 19)).toBe(1);
      expect(lowIn(12, 15)).toBeGreaterThan(lowIn(0, 8) + 0.1);
      expect(lowIn(0, 8)).toBeLessThan(0.6);
    }
  });

  it('hides the forces from each other', () => {
    for (const seed of seeds(6))
      expect(make('long', seed).map.figures.startsInSight).toBeLessThan(0.1);
  });
});

it('runs along a long board and across a wide one unless asked', () => {
  const same = (size: Size, canyonRuns: CanyonRuns) => {
    const usual = make(size, 3).map.hexes;
    return (
      JSON.stringify(usual) ===
      JSON.stringify(make(size, 3, { canyonRuns }).map.hexes)
    );
  };
  expect([same('long', 'along'), same('long', 'across')]).toEqual([
    true,
    false,
  ]);
  expect([same('wide', 'across'), same('wide', 'along')]).toEqual([
    true,
    false,
  ]);
});

it.each(['long', 'wide'] as const)(
  'has a wider floor on a %s board',
  (size) => {
    const share = (canyonFloor: 'narrow' | 'wide') =>
      mean(groundsOf(size, { canyonFloor }).map(floorShare));
    expect(share('wide')).toBeGreaterThan(share('narrow') + 0.08);
  },
);

it('opens its side canyons on the floor and outside the funnels', () => {
  mockLaid.length = 0;
  for (const size of ['long', 'greatLong'] as const) groundsOf(size);
  expect(mockLaid.length).toBeGreaterThan(64);
  for (const { draft, mouth, level } of mockLaid) {
    const { r, rows } = draft.board;
    expect(level).toBe(1);
    // A funnel is 7 rows long here; its last 3 may have one.
    expect(Math.abs(r[mouth]!)).toBeLessThan(rows.south - 4);
  }
});

it('leaves the start rows behind a side canyon on the plateau', () => {
  for (const { board, level } of groundsOf('wide'))
    for (let i = 0; i < board.count; i++)
      if (Math.abs(board.r[i]!) >= board.rows.south)
        expect(level[i]).toBeGreaterThan(1);
});

it('has a narrow river that leaves banks between the walls', () => {
  for (const size of ['long', 'wide'] as const) {
    const wet = groundsOf(size, { water: 'river' }).map(
      ({ depth, rivers }) =>
        Array.from(depth).filter((d) => d > 0).length / rivers[0]!.length,
    );
    expect(mean(wet)).toBeLessThan(1.5);
  }
});

it('has two gorges beside each other along a wide board', () => {
  for (const { board, level, rivers } of groundsOf('wide', {
    canyonRuns: 'along',
  })) {
    // The other stays dry.
    expect(rivers).toHaveLength(1);
    const middle = range(board.count).filter((i) => board.r[i] === 0);
    const low = parts(board, (i) => level[i]! <= 1 && inField(board, i));
    expect(
      low.filter((part) => part.some((i) => middle.includes(i))).length,
    ).toBeGreaterThanOrEqual(2);
  }
});

it('leaves no rock of a hex or two in the floor', () => {
  for (const { board, level } of [...groundsOf('long'), ...groundsOf('wide')])
    for (const rock of parts(board, (i) => level[i]! >= 3)) {
      const isCliff = rock.some((i) =>
        board.near[i]!.some((n) => level[i]! - level[n]! >= 3),
      );
      if (isCliff) expect(rock.length).toBeGreaterThanOrEqual(4);
    }
});

it.each([
  ['wide', 'along', 'dry_bed', 1512],
  ['wide', 'along', 'dry_bed', 6],
  ['wide', 'along', 'dry_bed', 18],
  ['long', 'across', 'river', 63],
] as const)(
  'has no lone pillar on a %s board, %s, %s, map %i',
  (size, canyonRuns, water, seed) => {
    const site = siteProfile(
      undefined,
      seed,
      {
        climate: water === 'river' ? 'temperate' : 'dry',
        landform: 'canyon',
        water,
      },
      RECTANGLE_SIZES[size],
    );
    const { board, height } = make(size, seed, { ...site, canyonRuns });
    for (const least of new Set(height))
      for (const rock of parts(board, (i) => height[i]! >= least)) {
        const steps = rock.flatMap((i) =>
          board.near[i]!.filter((n) => height[n]! < least).map(
            (n) => height[i]! - height[n]!,
          ),
        );
        if (Math.min(...steps) >= 3)
          expect(rock.length).toBeGreaterThanOrEqual(4);
      }
  },
);

it('climbs out of a side canyon on both sides before any lane is cut', () => {
  for (const { board, level, rivers } of groundsOf('wide')) {
    const reached = new Set(rivers.flat());
    for (const i of reached)
      for (const n of board.near[i]!)
        if (Math.abs(level[n]! - level[i]!) <= 2) reached.add(n);
    for (const row of [board.rows.north, board.rows.south])
      expect([...reached].some((i) => board.r[i] === row)).toBe(true);
  }
});

it('leaves no top of a hex or two on the second storey', () => {
  for (const { board, level, site } of [
    ...groundsOf('long'),
    ...groundsOf('wide'),
  ]) {
    // Two levels above the plateau, which lies at 4.2 and 0.9 of the relief.
    const top = Math.round(4.2 + site.relief * 0.9) + 2;
    for (const rock of parts(board, (i) => level[i]! >= top))
      expect(rock.length).toBeGreaterThanOrEqual(4);
  }
});

it('has more side canyons on a great board', () => {
  const ways = (size: Size) =>
    mean(seeds(4).map((seed) => waysUp(make(size, seed), 'south')));
  expect(ways('greatWide')).toBeGreaterThan(ways('wide') + 0.5);
});
