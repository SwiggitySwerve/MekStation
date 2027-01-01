/** The mountain one force holds and the other climbs, on all four rectangles. */
import type { IBattlefield } from '@/types/battlefield/Battlefield';
import type { ISiteLevels } from '@/types/battlefield/MapChoice';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { FIGURE_WARNINGS } from '@/types/battlefield/Battlefield';
import {
  SITE_CLIMATES,
  type SiteClimate,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  RECTANGLE_SIZES,
  SUPPORTED_MAP_RADII,
} from '@/utils/gameplay/mapRadii';

import { type IBattlefieldBoard } from '../board';
import { siteOptions, siteProfile } from '../climate';
import { crossingGround, routesAcross, separateRoutes } from '../crossing';
import { type IBattlefieldDraft, parts, range } from '../draft';
import { uneven } from '../evenness';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { withLevels } from '../levels';
import { hexagonRefusal } from '../pairs';
import { bends } from './maps';

type Size = keyof typeof RECTANGLE_SIZES;
const SIZES = ['long', 'wide', 'greatLong', 'greatWide'] as const;

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const seeds = (count: number) => range(count).map((n) => n + 1);

const siteOf = (
  size: Size,
  seed: number,
  levels: Partial<ISiteLevels> = {},
  climate: SiteClimate = 'temperate',
): ISiteProfile =>
  withLevels(
    siteProfile(
      undefined,
      seed,
      { climate, landform: 'mountain_climb' },
      RECTANGLE_SIZES[size],
    ),
    { woods: 'usual', hills: 'usual', ...levels },
    RECTANGLE_SIZES[size],
  );

/** The map of a seed, which must have one. */
function make(
  size: Size,
  seed: number,
  levels?: Partial<ISiteLevels>,
  climate?: SiteClimate,
) {
  const site = siteOf(size, seed, levels, climate);
  const made = generateBattlefield({ site, seed, ...RECTANGLE_SIZES[size] });
  if (!made.ok) throw new Error(made.faults[0]!.text);
  const map: IBattlefield = made.battlefield;
  const { board, moves } = crossingGround(map.hexes, RECTANGLE_SIZES[size]);
  const height = map.hexes.map(({ elevation }) => elevation);
  return { map, board, moves, height };
}
type Made = ReturnType<typeof make>;

/** Parts of under 4 hexes that stand 2 levels or more above all around them. */
const rocksOf = (board: IBattlefieldBoard, height: readonly number[]) =>
  range(Math.max(...height)).flatMap((low) =>
    parts(board, (i) => height[i]! > low).filter(
      (rock) =>
        rock.length < 4 &&
        rock.every((i) =>
          board.near[i]!.every((n) => rock.includes(n) || height[n]! < low),
        ),
    ),
  );

/** The bare ground of 16 seeds, before lanes and the road. */
const groundsOf = (
  size: Size,
  levels?: Partial<ISiteLevels>,
): IBattlefieldDraft[] =>
  seeds(16).map((seed) =>
    makeGround(
      siteOf(size, seed, levels),
      RECTANGLE_SIZES[size],
      new SeededRandom(seed),
    ),
  );

/** How far up a hex lies, from 0 at the south start row to 1 at the north. */
const up = ({ r, rows }: IBattlefieldBoard, i: number): number =>
  (rows.south - r[i]!) / (rows.south - rows.north);
const between = (board: IBattlefieldBoard, from: number, to: number) =>
  range(board.count).filter((i) => up(board, i) >= from && up(board, i) < to);
const middleOf = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[values.length >> 1]!;
/** The level of the middle hex of the row the top force starts in. */
const topOf = ({ board, level }: IBattlefieldDraft): number =>
  middleOf(between(board, 1, 1.01).map((i) => level[i]!));

const isRoad = ({ map }: Made, i: number): boolean =>
  map.hexes[i]!.features.some(({ type }) => type === TerrainType.Road);

describe.each(SIZES)('a mountain climb on the %s board', (size) => {
  let maps: readonly Made[];
  beforeAll(() => {
    maps = seeds(size.startsWith('great') ? 4 : 8).map((seed) =>
      make(size, seed, {
        ...(seed % 4 > 1 && { climbHeight: 'low' }),
        ...(seed % 2 && { climbRoad: 'off' }),
      }),
    );
  });

  it('is made in few tries, without a fault or a word of its height', () => {
    expect(mean(maps.map(({ map }) => map.tries))).toBeLessThan(2);
    for (const { map } of maps) {
      expect(guaranteeFaults(map.hexes, RECTANGLE_SIZES[size])).toEqual([]);
      expect(map.figures.heightDifference).toBeGreaterThan(1);
      expect(map.warnings).not.toContain('heightDifference');
      expect(map.uneven).toBe(false);
    }
  });

  it('has cliffs of 3 levels, none above 4 and no rock under 4 hexes', () => {
    for (const { board, height } of maps) {
      const steps = height.flatMap((h, i) =>
        board.near[i]!.map((n) => h - height[n]!),
      );
      expect(Math.max(...steps)).toBeGreaterThanOrEqual(3);
      expect(Math.max(...steps)).toBeLessThanOrEqual(4);
      expect(rocksOf(board, height)).toEqual([]);
    }
  });

  it('starts the top force under the peaks, on ground it can leave', () => {
    for (const { board, height, moves } of maps) {
      const start = range(board.count).filter(
        (i) => board.r[i] === board.rows.north,
      );
      const levels = start.map((i) => height[i]!);
      expect(Math.max(...levels) - middleOf(levels)).toBeLessThanOrEqual(3);
      expect(Math.max(...height)).toBeGreaterThan(middleOf(levels) + 1);
      const foot = range(board.count).filter(
        (i) => board.r[i] === board.rows.south,
      );
      for (const i of start.filter((at) =>
        moves.walk.starts.north.includes(at),
      ))
        expect(separateRoutes(board, moves.walk.steps, [i], foot, 1)).toBe(1);
    }
  });

  it('lets wheels up on the road and where there is none', () => {
    for (const made of maps) {
      const { board, moves, map } = made;
      const road = range(board.count).filter((i) => isRoad(made, i));
      if (map.recipe.site.climbRoad === 'off') {
        expect(road).toEqual([]);
        expect(routesAcross(board, moves.wheeled, 1)).toBe(1);
        continue;
      }
      const onRoad = moves.wheeled.steps.map((step, at) =>
        road.includes(Math.floor(at / 6)) && road.includes(board.beside[at]!)
          ? step
          : 0,
      );
      const ends = [board.rows.south, board.rows.north].map((row) =>
        road.filter((i) => board.r[i] === row),
      );
      expect(separateRoutes(board, onRoad, ends[0]!, ends[1]!, 1)).toBe(1);
      expect(separateRoutes(board, onRoad, ends[1]!, ends[0]!, 1)).toBe(1);
    }
  });
});

/** Means of seeds 1 to 16: 12.0, 6.1, 15.1 and 7.0 levels. */
it.each([
  ['long', 11, 13],
  ['wide', 5, 7],
  ['greatLong', 14, 16],
  ['greatWide', 6, 8],
] as const)('rises on the %s board by %i to %i levels', (size, least, most) => {
  const riseOf = (draft: IBattlefieldDraft) =>
    topOf(draft) -
    middleOf(between(draft.board, 0, 0.01).map((i) => draft.level[i]!));
  const high = mean(groundsOf(size).map(riseOf));
  expect(high).toBeGreaterThan(least);
  expect(high).toBeLessThan(most);
  const low = mean(groundsOf(size, { climbHeight: 'low' }).map(riseOf));
  expect(low / high).toBeGreaterThan(0.5);
  expect(low / high).toBeLessThan(0.7);
});

describe('the slope of a climb', () => {
  const grounds = { long: groundsOf('long'), wide: groundsOf('wide') };
  const each = (of: (draft: IBattlefieldDraft) => number) =>
    (['long', 'wide'] as const).map((size) => mean(grounds[size].map(of)));

  it('has spurs and gullies, so a row goes up and down', () => {
    /** Mean difference in level along the rows half way up. */
    const along = ({ board, level }: IBattlefieldDraft) => {
      const rows = new Map<number, number[]>();
      for (const i of between(board, 0.25, 0.75))
        rows.set(board.r[i]!, [...(rows.get(board.r[i]!) ?? []), level[i]!]);
      return mean(
        Array.from(rows.values(), (row) => Math.max(...row) - Math.min(...row)),
      );
    };
    const [long, wide] = each(along);
    // 2.95 and 3.63; without them under 2.
    expect(long).toBeGreaterThan(2.5);
    expect(wide).toBeGreaterThan(3);
  });

  it('has steps that are a cliff here and fade there', () => {
    /** Of the edges that go up, those by 2 levels or more. */
    const steep = ({ board, level }: IBattlefieldDraft) => {
      const rises = between(board, 0.08, 0.85).flatMap((i) =>
        board.near[i]!.map((n) => level[n]! - level[i]!).filter(
          (rise) => rise > 0,
        ),
      );
      return mean(rises.map((rise) => (rise >= 2 ? 1 : 0)));
    };
    for (const share of each(steep)) {
      expect(share).toBeGreaterThan(0.22);
      expect(share).toBeLessThan(0.45);
    }
  });

  it('has level shoulders half way up', () => {
    /** Hexes half way up with level ground for 2 hexes all round. */
    const broad = ({ board, level }: IBattlefieldDraft) =>
      between(board, 0.35, 0.75).filter((i) =>
        board.near[i]!.every((n) =>
          [n, ...board.near[n]!].every((at) => level[at] === level[i]),
        ),
      ).length;
    const [long, wide] = each(broad);
    // 40 and 9; of the steps alone 19 and 4.
    expect(long).toBeGreaterThan(28);
    expect(wide).toBeGreaterThan(6);
  });

  it('has no bump under 4 hexes', () => {
    for (const { board, level } of [...grounds.long, ...grounds.wide])
      for (const low of range(Math.max(...level)))
        for (const { length } of parts(board, (i) => level[i]! > low))
          expect(length).toBeGreaterThanOrEqual(4);
  });

  it('ends in peaks with saddles between them and no table', () => {
    for (const draft of [...grounds.long, ...grounds.wide]) {
      const { board, level } = draft;
      const top = topOf(draft);
      const peaks = parts(board, (i) => level[i]! >= top + 2);
      expect(peaks.length).toBeGreaterThanOrEqual(1);
      for (const peak of peaks)
        expect(peak.length).toBeLessThan(board.count / 12);
      const crest = range(board.count)
        .filter((i) => Math.abs(board.r[i]! - board.rows.north - 3) <= 2)
        .map((i) => level[i]!);
      expect(Math.min(...crest)).toBeLessThan(top);
    }
  });

  it('is bare rock high up and wooded low down', () => {
    const more = (marked: (draft: IBattlefieldDraft, i: number) => boolean) =>
      each((draft) => {
        const share = (from: number, to: number) =>
          mean(
            between(draft.board, from, to).map((i) =>
              marked(draft, i) ? 1 : 0,
            ),
          );
        return share(0.6, 0.9) - share(0.05, 0.4);
      });
    for (const rock of more(({ ground }, i) => ground[i] === TerrainType.Rough))
      expect(rock).toBeGreaterThan(0.15);
    for (const trees of more(({ woods }, i) => !!woods[i]))
      expect(trees).toBeLessThan(-0.05);
  });

  it('hides the forces from each other on a long board', () => {
    // 5% of the pairs of start hexes on average.
    const seen = seeds(8).map(
      (seed) => make('long', seed).map.figures.startsInSight!,
    );
    expect(mean(seen)).toBeLessThan(0.12);
  });
});

it('bends its road, and more often on a great board', () => {
  const count = (size: Size) =>
    mean(
      seeds(6).map((seed) => {
        const made = make(size, seed);
        const { board } = made;
        const rows = Array.from(new Set(board.r)).toSorted((a, b) => a - b);
        const way = rows.map((r) => ({
          r,
          u: mean(
            range(board.count)
              .filter((i) => board.r[i] === r && isRoad(made, i))
              .map((i) => board.u[i]!),
          ),
        }));
        return bends(way, 3).length;
      }),
    );
  const long = count('long');
  expect(long).toBeGreaterThanOrEqual(2);
  expect(count('greatLong')).toBeGreaterThan(long + 0.4);
});

it('bends its road beside the peaks, where wheels can drive it at once', () => {
  // With a bend on a peak these maps take 2 to 4 tries each.
  const tries = [2, 3, 9, 12, 18].map((seed) => make('long', seed).map.tries);
  expect(mean(tries)).toBeLessThan(1.5);
});

it('is the same mountain with the player on top, turned half round', () => {
  const foot = make('long', 4);
  const top = make('long', 4, { high: 'south' });
  const order = (levels: readonly number[]) => levels.toReversed();
  expect(top.height).toEqual(order(foot.height));
  expect(top.map.hexes.map(({ coordinate }) => coordinate)).toEqual(
    foot.map.hexes.map(({ coordinate }) => coordinate),
  );
  expect(top.map.hexes.map(({ features }) => features)).toEqual(
    foot.map.hexes.map(({ features }) => features).toReversed(),
  );
  expect(guaranteeFaults(top.map.hexes, RECTANGLE_SIZES.long)).toEqual([]);
  const { crossing, startRise, wayUp, behind } = foot.map.figures;
  expect(top.map.figures).toMatchObject({ crossing, startRise, wayUp });
  expect([behind.heightDifference, top.map.figures.behind.heightDifference])
    // The south starts low, unless the player has the top.
    .toEqual(['south', 'north']);
});

it.each([
  ['wide', 1422, 'scorched', 'low'],
  ['long', 1365, 'dry', 'high'],
] as const)(
  'looks for a %s map %i whose starts are out of sight in a %s climate',
  (size, seed, climate, climbHeight) => {
    const { figures } = make(size, seed, { climbHeight }, climate).map;
    // 0.85 and 0.80 in the first try without a fault.
    expect(figures.startsInSight).toBeLessThan(0.4);
  },
);

it('tells the price of the way up where the way down costs more', () => {
  for (const high of ['north', 'south'] as const) {
    const { crossing, wayUp } = make('long', 43, { high }).map.figures;
    expect([wayUp!.walk, crossing.walk]).toEqual([45, 46]);
  }
});

it('still warns of a longer walk, and of its height alone does not', () => {
  const { figures, warnings } = make('greatWide', 40).map;
  expect(figures.heightDifference).toBeGreaterThan(
    FIGURE_WARNINGS.heightDifference,
  );
  expect(warnings).toEqual(['walkDifference']);
});

it('leaves no rock where a lane cuts a piece off the slope', () => {
  for (const [seed, climbHeight] of [
    [165, 'high'],
    [104, 'low'],
  ] as const) {
    const { board, height } = make('long', seed, { climbHeight });
    expect(rocksOf(board, height)).toEqual([]);
  }
});

it('leaves only the height of this landform out of what is uneven', () => {
  const draft = makeGround(
    siteOf('long', 1),
    RECTANGLE_SIZES.long,
    new SeededRandom(1),
  );
  draft.woods.fill(0);
  expect(uneven(draft)).toBe(0);
  expect(
    uneven({ ...draft, site: { ...draft.site, landform: 'hills' } }),
  ).toBeGreaterThan(1);
  for (const i of between(draft.board, 0.6, 1)) draft.woods[i] = 1;
  expect(uneven(draft)).toBeGreaterThan(1);
});

describe('a mountain climb is chosen by name', () => {
  it('and no map number draws one, in any climate or size', () => {
    const sizes = [
      ...SUPPORTED_MAP_RADII.map((radius) => ({ radius })),
      ...Object.values(RECTANGLE_SIZES),
    ];
    const drawn = new Set(
      sizes.flatMap((size) =>
        SITE_CLIMATES.flatMap((climate) =>
          seeds(150).map(
            (seed) => siteProfile(undefined, seed, { climate }, size).landform,
          ),
        ),
      ),
    );
    expect(drawn).not.toContain('mountain_climb');
    expect(drawn.size).toBeGreaterThan(7);
  });

  it('on a rectangle of any climate, and never on a hexagon', () => {
    for (const climate of SITE_CLIMATES)
      expect(
        siteOptions({ climate }, RECTANGLE_SIZES.long).landform,
      ).toContainEqual({ value: 'mountain_climb' });
    const needs = 'A mountain climb needs a long or wide map.';
    expect(hexagonRefusal('mountain_climb')).toBe(needs);
    for (const radius of SUPPORTED_MAP_RADII)
      expect(
        generateBattlefield({ site: siteOf('long', 1), seed: 1, radius }),
      ).toMatchObject({ ok: false });
  });
});
