/** The two great boards, of about 1,520 hexes: what goes by area or length there. */
import type { Landform, SiteWater } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { boardOf, noiseField } from '../board';
import { type IBattlefieldDraft } from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { openLanes } from '../lanes';
import { readRecipe, recipeText } from '../recipe';
import { TRIAL_SITES } from './trialSites';

const GREAT = ['greatLong', 'greatWide'] as const;
type Great = (typeof GREAT)[number];

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const seeds = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

/** The bare ground of 24 seeds, before woods and roads. */
const groundsOf = (
  size: Great,
  landform: Landform,
  water: SiteWater,
): IBattlefieldDraft[] =>
  seeds(24).map((seed) =>
    makeGround(
      TRIAL_SITES[landform]![water]!,
      RECTANGLE_SIZES[size],
      new SeededRandom(seed),
    ),
  );

describe.each(GREAT)('the %s map', (size) => {
  const board = RECTANGLE_SIZES[size];

  it.each([
    ['plain', 'none'],
    ['hills', 'river'],
    ['valley', 'river'],
    ['mountain_side', 'none'],
  ] as const)(
    'can be a %s with water "%s", whose code reads back',
    (...site) => {
      const [landform, water] = site;
      for (const seed of seeds(3)) {
        const made = generateBattlefield({
          site: TRIAL_SITES[landform]![water]!,
          seed,
          ...board,
        });
        if (!made.ok) throw new Error(made.faults[0]!.text);
        const { hexes, recipe } = made.battlefield;
        expect(hexes).toHaveLength(boardOf(board).count);
        expect(guaranteeFaults(hexes, board)).toEqual([]);
        expect(readRecipe(recipeText(recipe))).toEqual({ recipe });
      }
    },
  );

  // .48 and .47 over 24 seeds; .35 with the 14 hills of a board of 919 hexes.
  it('is filled with hills', () => {
    const high = groundsOf(size, 'hills', 'none').map(({ level }) =>
      mean(Array.from(level, (h) => (h >= 3 ? 1 : 0))),
    );
    expect(mean(high)).toBeGreaterThan(0.42);
  });

  // .08 over 24 seeds; .04 with the one grove of a hexagon.
  it('has two groves on a plain', () => {
    const share = groundsOf(size, 'plain', 'none').map(
      ({ board, grove }) => grove.size / board.count,
    );
    expect(mean(share)).toBeGreaterThan(0.06);
  });

  it('has a ford within 16 hexes all along its river', () => {
    for (const { board, rivers, fords } of groundsOf(size, 'valley', 'river')) {
      const line = rivers[0]!;
      // A river that runs the short way is no longer than one of a hexagon.
      if (line.length < board.halfLong + board.halfWide) continue;
      const at = line.flatMap((i, k) => (fords.has(i) ? [k] : []));
      const ends = [-1, ...at, line.length];
      const farthest = ends
        .slice(1)
        .map((k, n) => k - ends[n]!)
        .reduce((most, gap) => Math.max(most, gap), 0);
      expect(at.length).toBeGreaterThanOrEqual(4);
      expect(farthest).toBeLessThanOrEqual(16);
    }
  });

  it('has up to a side stream for every 26 hexes its river crosses', () => {
    const grounds = groundsOf(size, 'valley', 'river');
    expect(
      Math.max(...grounds.map(({ rivers }) => rivers.length - 1)),
    ).toBeGreaterThan(1);
    for (const { board, rivers } of grounds)
      expect(rivers.length - 1).toBeLessThanOrEqual(
        Math.round((2 * (board.halfLong + board.halfWide)) / 26),
      );
  });

  it('repeats no noise from one side to the other', () => {
    const { count, at, q, r } = boardOf(board);
    const noise = noiseField(boardOf(board), new SeededRandom(1), 2, 1);
    // A lattice of 16 values of 2 hexes each comes back after 32 hexes.
    const same = Array.from({ length: count }, (_, i) => {
      const other = at(q[i]! + 32, r[i]!);
      return other < 0 ? undefined : Math.abs(noise[i]! - noise[other]!);
    }).filter((gap) => gap !== undefined);
    if (size === 'greatWide') expect(same.length).toBeGreaterThan(500);
    if (same.length > 0) expect(mean(same)).toBeGreaterThan(0.1);
  });
});

// 23 over 24 seeds; 15, as on the other boards, when they keep within 9 hexes
// of the middle. A force of four stands over 30 hexes.
it('opens its lanes over the front of a great wide map', () => {
  const spans = groundsOf('greatWide', 'hills', 'river').map((draft) => {
    openLanes(draft);
    const middles = draft.lanes.map((lane) =>
      mean(lane.map((i) => draft.board.u[i]!)),
    );
    return Math.max(...middles) - Math.min(...middles);
  });
  expect(mean(spans)).toBeGreaterThan(19);
});
