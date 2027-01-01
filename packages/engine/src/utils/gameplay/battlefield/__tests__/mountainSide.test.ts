/** The mountain along one flank, and the other landforms on the same boards. */
import { createHash } from 'node:crypto';

import type { IBattlefield } from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  MountainFlank,
} from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import {
  RECTANGLE_SIZES,
  SUPPORTED_MAP_RADII,
} from '@/utils/gameplay/mapRadii';

import type { IBattlefieldBoard } from '../board';

import { siteOptions, siteProfile } from '../climate';
import { crossingGround } from '../crossing';
import { type IBattlefieldDraft, parts, rangeOf, wetHexes } from '../draft';
import { generateBattlefield } from '../generate';
import { GENERATOR_VERSION } from '../generatorVersion';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { joinRows, mainGround, openLanes } from '../lanes';
import { withLevels } from '../levels';
import { readRecipe, recipeText } from '../recipe';
import { closeRange, ridgeFaults } from '../shapes/mountains';
import { TRIAL_SITES } from './trialSites';

const MOUNTAIN = TRIAL_SITES.mountain_side!.none!;
const SHAPES = ['long', 'wide'] as const;
type Shape = (typeof SHAPES)[number];
/** Ground this high is on the wall: the shelf ends at 5. */
const ON_WALL = 6;

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = (values: readonly number[]): number =>
  Math.sqrt(mean(values.map((value) => (value - mean(values)) ** 2)));

interface IMade {
  readonly map: IBattlefield;
  readonly board: IBattlefieldBoard;
  readonly height: readonly number[];
  /** The largest ground a walker can move about on. */
  readonly walk: ReadonlySet<number>;
}

/** The map of a site and seed, which must have one. */
function make(site: ISiteProfile, shape: Shape, seed: number): IMade {
  const size = RECTANGLE_SIZES[shape];
  const result = generateBattlefield({ site, seed, ...size });
  if (!result.ok) throw new Error(`No map: ${result.faults[0]!.text}`);
  const map = result.battlefield;
  const { board, moves } = crossingGround(map.hexes, size);
  return {
    map,
    board,
    height: map.hexes.map(({ elevation }) => elevation),
    walk: mainGround(board, moves.walk.steps),
  };
}

const seeds = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

/** The mean over the bare ground of 40 seeds, before woods and roads. */
const overGrounds = (
  site: ISiteProfile,
  shape: Shape,
  of: (draft: IBattlefieldDraft) => number,
): number =>
  mean(
    seeds(40).map((seed) =>
      of(makeGround(site, RECTANGLE_SIZES[shape], new SeededRandom(seed))),
    ),
  );

/**
 * How much farther than its average row the farthest row of the mountain comes
 * into the map, as a share of the width. Ground of 3 levels or more is counted
 * as far as it joins the mountain.
 */
function reachOfSpurs({ board, level }: IBattlefieldDraft): number {
  const mountain = parts(board, (i) => level[i]! >= 3).toSorted(
    (a, b) => b.length - a.length,
  )[0]!;
  const side = Math.sign(mean(mountain.map((i) => board.u[i]!)));
  const farthest = new Map<number, number>();
  for (const i of mountain) {
    const r = board.r[i]!;
    const into = board.halfWide - side * board.u[i]!;
    farthest.set(r, Math.max(farthest.get(r) ?? 0, into));
  }
  const rows = Array.from(farthest.values());
  return (Math.max(...rows) - mean(rows)) / (2 * board.halfWide);
}

/** The hexes of each row that is at least 2 inside both start rows. */
const innerRows = ({ board }: IMade): number[][] => {
  const rows = new Map<number, number[]>();
  for (let i = 0; i < board.count; i++)
    if (Math.abs(board.r[i]!) <= board.rows.south - 2)
      rows.set(board.r[i]!, [...(rows.get(board.r[i]!) ?? []), i]);
  return Array.from(rows.values());
};

/** Hexes of the wall on a side of the board: -1 for the left, 1 for the right. */
const wallOn = ({ board, height }: IMade, side: number): number =>
  height.filter((h, i) => h >= ON_WALL && board.u[i]! * side > 0).length;

const woodsOf = ({ map }: IMade): number =>
  mean(
    map.hexes.map(({ features }) =>
      features.some(({ type }) => type.endsWith('_woods')) ? 1 : 0,
    ),
  );

/**
 * Limits for the averages of 16 maps. Of seeds 1 to 400 the averages are, long
 * and wide: wall .213 and .172 of the map, its breadth differs by 1.60 and 1.57
 * hexes from row to row and its top by 1.06 and .74 levels, 3.7% and 15.2% of
 * the pairs of start hexes see each other, and 1.14 and 1.12 tries are needed.
 */
const LIMITS = {
  long: { wall: [0.18, 0.24], breadth: 1.2, top: 0.8, sight: [0.01, 0.07] },
  wide: { wall: [0.14, 0.2], breadth: 1.1, top: 0.5, sight: [0.09, 0.21] },
} as const;

/** Areas of one level that lie 2 levels or more below all around them. */
const hollows = ({ board, height }: IMade): number[][] =>
  Array.from(new Set(height)).flatMap((level) =>
    parts(board, (i) => height[i] === level).filter((area) => {
      const inside = new Set(area);
      return area.every((i) =>
        board.near[i]!.every((n) => inside.has(n) || height[n]! >= level + 2),
      );
    }),
  );

/** Maps with a hollow in a ring of rocks, if it is not filled from outside. */
const HOLLOW_SEEDS = {
  long: [500026, 500135, 500196, 500219, 500327],
  wide: [500101, 500152, 500454],
} as const;
/**
 * Maps whose top stays closed when a way up is laid without care: one step too
 * high above its surroundings, one of two tops without a way, a way that splits
 * the top.
 */
const TOP_SEEDS = {
  long: [1004, 1227, 500051, 500087],
  wide: [1109, 1596, 500122, 500262],
} as const;

describe.each(SHAPES)('a mountain side on the %s map', (shape) => {
  const limits = LIMITS[shape];
  let maps: readonly IMade[];
  beforeAll(() => {
    maps = seeds(16).map((seed) => make(MOUNTAIN, shape, seed));
  });

  it('is made in few tries, fair and without a fault', () => {
    expect(mean(maps.map(({ map }) => map.tries))).toBeLessThanOrEqual(1.4);
    // Every try costs the same time, about 100 ms.
    expect(Math.max(...maps.map(({ map }) => map.tries))).toBeLessThan(5);
    for (const { map } of maps) {
      expect(map.uneven).toBe(false);
      expect(guaranteeFaults(map.hexes, RECTANGLE_SIZES[shape])).toEqual([]);
    }
  });

  it('has cliffs, and none of more than 4 levels', () => {
    for (const { board, height } of maps)
      expect(
        Math.max(
          ...height.flatMap((h, i) =>
            board.near[i]!.map((n) => h - height[n]!),
          ),
        ),
      ).toBe(4);
  });

  it('has a high wall, as broad as it was designed', () => {
    for (const { height } of maps)
      expect(Math.max(...height)).toBeGreaterThanOrEqual(8);
    const share = mean(
      maps.map(({ height }) => mean(height.map((h) => (h >= ON_WALL ? 1 : 0)))),
    );
    expect(share).toBeGreaterThan(limits.wall[0]);
    expect(share).toBeLessThan(limits.wall[1]);
  });

  it('has a wall that differs along its length', () => {
    const overRows = (of: (heights: readonly number[]) => number) =>
      mean(
        maps.map((made) =>
          spread(
            innerRows(made).map((row) => of(row.map((i) => made.height[i]!))),
          ),
        ),
      );
    expect(
      overRows((row) => row.filter((h) => h >= ON_WALL).length),
    ).toBeGreaterThan(limits.breadth);
    expect(overRows((row) => Math.max(...row))).toBeGreaterThan(limits.top);
  });

  // .29 and .17 over 400 seeds; .17 and .09 without the spurs.
  it('sends spurs into the open ground', () => {
    expect(overGrounds(MOUNTAIN, shape, reachOfSpurs)).toBeGreaterThan(
      shape === 'long' ? 0.22 : 0.125,
    );
  });

  it('stands on one flank and leaves the other open', () => {
    for (const made of maps) {
      const [left, right] = [wallOn(made, -1), wallOn(made, 1)];
      expect(Math.min(left, right)).toBeLessThan(0.1 * Math.max(left, right));
    }
  });

  it('hides most start hexes from each other', () => {
    const sight = mean(maps.map(({ map }) => map.figures.startsInSight!));
    expect(sight).toBeGreaterThan(limits.sight[0]);
    expect(sight).toBeLessThan(limits.sight[1]);
  });

  it('closes no hollow on all sides', () => {
    const odd = HOLLOW_SEEDS[shape].map((seed) => make(MOUNTAIN, shape, seed));
    for (const made of [...maps, ...odd]) expect(hollows(made)).toEqual([]);
  });

  it('joins both start rows', () => {
    for (const { board, height, walk } of maps)
      for (const row of [-board.rows.south, board.rows.south]) {
        const start = height.flatMap((_, i) => (board.r[i] === row ? [i] : []));
        expect(
          start.filter((i) => walk.has(i)).length / start.length,
        ).toBeGreaterThan(0.7);
      }
  });

  // The lower cliff with its ledge ends at 8.
  it('lets walkers onto the top, and onto every large part of it', () => {
    const odd = TOP_SEEDS[shape].map((seed) => make(MOUNTAIN, shape, seed));
    for (const { board, height, walk } of [...maps, ...odd]) {
      const reached = Math.max(...Array.from(walk, (i) => height[i]!));
      expect(Math.max(...height) - reached).toBeLessThan(2);
      const closed = parts(board, (i) => !walk.has(i)).filter(
        (part) => part.length > 10 && part.some((i) => height[i]! > 8),
      );
      expect(closed).toEqual([]);
    }
  });

  // 15 and 14 hexes a map over 40 seeds; 1.5 and .8 without the rocks.
  it('has hills of rock in the open ground', () => {
    const rocks = overGrounds(MOUNTAIN, shape, ({ board, level }) => {
      const high = parts(board, (i) => level[i]! >= 3).map((p) => p.length);
      return high.reduce((sum, n) => sum + n, 0) - Math.max(...high);
    });
    expect(rocks).toBeGreaterThan(8);
  });

  // Up the wall in 95% and 72% of 1,000 maps; 76% and 47% with trees and rough
  // on the ways.
  it('lets wheels up to the shelf, and up the wall in most maps', () => {
    const highest = maps.map(({ map, board, height }) => {
      const { moves } = crossingGround(map.hexes, RECTANGLE_SIZES[shape]);
      return Math.max(
        ...Array.from(
          mainGround(board, moves.wheeled.steps),
          (i) => height[i]!,
        ),
      );
    });
    expect(Math.min(...highest)).toBeGreaterThanOrEqual(3);
    expect(highest.filter((h) => h >= ON_WALL).length).toBeGreaterThanOrEqual(
      shape === 'long' ? 14 : 11,
    );
  });
});

// .3 hexes a map over 60 seeds; 2.4 where lanes may cut into the wall.
it('the wall of a mountain side is left whole by the lanes', () => {
  const lowered = overGrounds(MOUNTAIN, 'long', (draft) => {
    const before = Array.from(draft.level);
    openLanes(draft);
    joinRows(draft);
    return before.filter((h, i) => h >= ON_WALL && draft.level[i]! < h).length;
  });
  expect(lowered).toBeLessThan(1);
});

const USUAL = { woods: 'usual', hills: 'usual' } as const;
/** The mountain side with its mountain on one flank, or without one on either. */
const on = (mountainOn?: MountainFlank) =>
  withLevels(MOUNTAIN, { ...USUAL, mountainOn });

describe('the choices of a mountain side', () => {
  const six = (site: ISiteProfile, shape: Shape = 'long') =>
    seeds(6).map((seed) => make(site, shape, seed));
  const sides = (maps: readonly IMade[]) =>
    maps.map((made) => (wallOn(made, -1) > wallOn(made, 1) ? 'left' : 'right'));

  it('put the mountain on the left or the right of the player', () => {
    for (const shape of SHAPES)
      for (const flank of ['left', 'right'] as const)
        expect(new Set(sides(six(on(flank), shape)))).toEqual(new Set([flank]));
  });

  it('draw the side where either will do, and then make the same map', () => {
    const either = six(on());
    const drawn = sides(either);
    expect(new Set(drawn).size).toBe(2);
    expect(make(on(drawn[0]!), 'long', 1).map.hexes).toEqual(
      either[0]!.map.hexes,
    );
  });

  it('grow fewer or more woods', () => {
    const [less, usual, more] = (['less', 'usual', 'more'] as const).map(
      (woods) =>
        mean(six(withLevels(MOUNTAIN, { woods, hills: 'usual' })).map(woodsOf)),
    );
    expect(usual).toBeGreaterThan(0.05);
    expect(less).toBeLessThan(usual! * 0.8);
    expect(more).toBeGreaterThan(usual! * 1.2);
  });

  it('are kept in the map code, the side on this landform only', () => {
    const recipe = {
      site: on('right'),
      seed: 4,
      ...RECTANGLE_SIZES.wide,
      generatorVersion: GENERATOR_VERSION,
    };
    expect(readRecipe(recipeText(recipe))).toEqual({ recipe });
    const wrong = [
      { ...recipe, site: { ...recipe.site, mountainOn: 'north' } },
      {
        ...recipe,
        site: { ...TRIAL_SITES.hills!.none!, mountainOn: 'left' },
      },
    ];
    for (const value of wrong)
      expect(readRecipe(recipeText(value as typeof recipe))).toHaveProperty(
        'error',
      );
  });

  it.each(SUPPORTED_MAP_RADII)(
    'are refused on a hexagon of radius %i, and never drawn there',
    (radius) => {
      for (const climate of SITE_CLIMATES) {
        const entry = siteOptions({ climate }, radius).landform.find(
          ({ value }) => value === 'mountain_side',
        );
        expect(entry?.reason).toBe('A mountain side needs a long or wide map.');
      }
      for (const seed of seeds(200))
        expect(siteProfile(undefined, seed, {}, radius).landform).not.toBe(
          'mountain_side',
        );
    },
  );

  it('can be chosen on a rectangle in every climate, and make a map', () => {
    for (const shape of SHAPES)
      for (const climate of SITE_CLIMATES) {
        const size = RECTANGLE_SIZES[shape];
        const entry = siteOptions({ climate }, size).landform.find(
          ({ value }) => value === 'mountain_side',
        );
        expect(entry).toEqual({ value: 'mountain_side' });
        const choices = { climate, landform: 'mountain_side' } as const;
        make(siteProfile(undefined, 3, choices, size), shape, 3);
      }
  });

  it('leaves coasts and islands to the hexagons, and has no beach', () => {
    for (const shape of SHAPES) {
      const size = RECTANGLE_SIZES[shape];
      const reasonOf = (landform: string) =>
        siteOptions({}, size).landform.find(({ value }) => value === landform)
          ?.reason;
      expect(reasonOf('coast')).toBe(
        'A long or wide map cannot be a coast yet.',
      );
      expect(reasonOf('islands')).toBe(
        'A long or wide map cannot be islands yet.',
      );
      const ground = (landform: 'mountain_side' | 'hills') =>
        siteProfile(undefined, 1, { climate: 'temperate', landform }, size)
          .groundCover;
      expect(ground('mountain_side')).toEqual(ground('hills'));
    }
    for (const seed of seeds(200))
      expect(['coast', 'islands']).not.toContain(
        siteProfile(undefined, seed, {}, RECTANGLE_SIZES.wide).landform,
      );
  });

  it('may be drawn on a rectangle', () => {
    const drawn = seeds(100).map(
      (seed) => siteProfile(undefined, seed, {}, RECTANGLE_SIZES.long).landform,
    );
    expect(drawn).toContain('mountain_side');
  });
});

describe('the other landforms on a rectangle', () => {
  it.each([
    ['plain', 'long'],
    ['hills', 'long'],
    ['plain', 'wide'],
    ['hills', 'wide'],
    ['valley', 'wide'],
  ] as const)('a %s on the %s map, with each water', (landform, shape) => {
    for (const site of Object.values(TRIAL_SITES[landform]!))
      for (const seed of seeds(4)) {
        const { map } = make(site, shape, seed);
        expect(guaranteeFaults(map.hexes, RECTANGLE_SIZES[shape])).toEqual([]);
      }
  });
});

// .53 and .55 over 400 seeds; .42 and .44 with the hills laid for a hexagon.
it.each(SHAPES)('the hills fill the %s map', (shape) => {
  const share = overGrounds(TRIAL_SITES.hills!.none!, shape, ({ level }) =>
    mean(Array.from(level, (h) => (h >= 3 ? 1 : 0))),
  );
  expect(share).toBeGreaterThan(0.48);
});

// .46 and .50 over 400 seeds; .65 and .25 with the lake laid for a hexagon.
it.each(SHAPES)('a lake lies half way to a side of the %s map', (shape) => {
  const aside = overGrounds(TRIAL_SITES.plain!.lake!, shape, (draft) => {
    const middle = mean(wetHexes(draft).map((i) => draft.board.u[i]!));
    return Math.abs(middle) / draft.board.halfWide;
  });
  expect(aside).toBeGreaterThan(0.35);
  expect(aside).toBeLessThan(0.58);
});

// .078 over 400 seeds; .043 with the features of a hexagon.
it('a long plain has the groves of two hexagons', () => {
  const share = overGrounds(
    TRIAL_SITES.plain!.none!,
    'long',
    ({ board, grove }) => grove.size / board.count,
  );
  expect(share).toBeGreaterThan(0.06);
});

// 11.3 hexes over 40 seeds; 5.9 with rises of half the length.
it('a rise on a long plain is a dozen hexes long', () => {
  const rises = seeds(40).flatMap((seed) => {
    const { limit } = makeGround(
      TRIAL_SITES.plain!.none!,
      RECTANGLE_SIZES.long,
      new SeededRandom(seed),
    );
    return limit.filter((n) => n === 2).length || [];
  });
  expect(mean(rises)).toBeGreaterThan(9);
});

it('a long plain has one rise or dry bed at most, so no step of 3', () => {
  for (const seed of seeds(16)) {
    const { board, height } = make(TRIAL_SITES.plain!.none!, 'long', seed);
    for (const [i, h] of height.entries())
      for (const n of board.near[i]!) expect(h - height[n]!).toBeLessThan(3);
  }
});

// A range parts the two sides and is closed but for its passes; this wall is not.
it('a mountain side is no range between the sides', () => {
  for (const shape of SHAPES) {
    const draft = makeGround(
      MOUNTAIN,
      RECTANGLE_SIZES[shape],
      new SeededRandom(3),
    );
    expect(draft.ridge!.crest.size).toBeGreaterThan(20);
    expect(rangeOf(draft)).toBeUndefined();
    expect(ridgeFaults(draft)).toEqual([]);
    const before = Array.from(draft.level);
    closeRange(draft);
    expect(Array.from(draft.level)).toEqual(before);
  }
});

// The maps of a seed stay what they are: a changed hash is a changed map.
it.each([
  ['mountain_side', 'long', '881b9096ddde158c'],
  ['mountain_side', 'wide', '44cf77b66518c14d'],
  ['plain', 'long', '4627297cc0a64aab'],
  ['hills', 'long', '174d738df8c0a254'],
] as const)('a %s on the %s map is the same map again', (...pinned) => {
  const [landform, shape, hash] = pinned;
  expect(
    createHash('sha256')
      .update(
        JSON.stringify(make(TRIAL_SITES[landform]!.none!, shape, 1).map.hexes),
      )
      .digest('hex')
      .slice(0, 16),
  ).toBe(hash);
});
