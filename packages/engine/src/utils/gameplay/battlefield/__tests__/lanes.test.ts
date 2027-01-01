import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { crossingGround, routesAcross, stepsOn } from '../crossing';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  isStart,
  newDraft,
  range,
} from '../draft';
import { uneven } from '../evenness';
import { joinRows, openingPrice, openLanes } from '../lanes';
import { TRIAL_SITES } from '../trialSites';
import { waterFaults } from '../water';

/** Flat ground on which cliffs may stand, so that only a lane takes them down. */
const flat = (radius: number) => {
  const draft = newDraft(
    TRIAL_SITES.valley!.river!,
    hexagonOf(radius),
    new SeededRandom(1),
  );
  draft.limit.fill(9);
  return draft;
};

/** Does `what` to every hex of the row at `r`. */
const onRow = (
  draft: IBattlefieldDraft,
  r: number,
  what: (i: number) => void,
) => range(draft.board.count).forEach((i) => draft.board.r[i] === r && what(i));

const wheelWays = (draft: IBattlefieldDraft) => {
  const { board, moves } = crossingGround(
    hexesOf(draft),
    hexagonOf(draft.board.radius),
  );
  return routesAcross(board, moves.wheeled, 3);
};

/** Whether each hex of the row at `r` is reached by wheels from the other row. */
const reached = (draft: IBattlefieldDraft, r: number) => {
  const { board, moves } = crossingGround(
    hexesOf(draft),
    hexagonOf(draft.board.radius),
  );
  return range(board.count)
    .filter((i) => board.r[i] === r)
    .filter((i) =>
      routesAcross(
        board,
        {
          ...moves.wheeled,
          starts: { north: [i], south: moves.wheeled.starts.north },
        },
        1,
      ),
    ).length;
};

describe('openLanes', () => {
  it.each([
    [8, 2],
    [9, 3],
  ])('opens ways for wheels at radius %i: %i lanes', (radius, lanes) => {
    const draft = flat(radius);
    onRow(draft, 0, (i) => (draft.level[i] = 3));
    expect(wheelWays(draft)).toBe(0);
    openLanes(draft);
    expect(draft.lanes).toHaveLength(lanes);
    expect(wheelWays(draft)).toBeGreaterThanOrEqual(2);
  });

  it('takes the fords a river already has and changes nothing else', () => {
    const draft = flat(8);
    onRow(draft, 0, (i) => (draft.depth[i] = 2));
    for (const q of [-4, 4]) {
      const i = draft.board.at(q, 0);
      draft.depth[i] = 0;
      draft.fords.add(i);
    }
    const before = [...draft.depth];
    openLanes(draft);
    expect([...draft.depth]).toEqual(before);
    expect(
      draft.lanes.map((lane) => lane.some((i) => draft.fords.has(i))),
    ).toEqual([true, true]);
  });

  it('opens fords through a frozen river, over which wheels may not go', () => {
    const draft = flat(8);
    onRow(draft, 0, (i) => {
      draft.depth[i] = 1;
      draft.ice[i] = 1;
    });
    openLanes(draft);
    expect(wheelWays(draft)).toBeGreaterThanOrEqual(1);
  });

  it('clears trees and rough from a lane', () => {
    const draft = flat(8);
    onRow(draft, 0, (i) => (draft.woods[i] = 2));
    onRow(draft, 1, (i) => (draft.ground[i] = TerrainType.Rough));
    openLanes(draft);
    expect(wheelWays(draft)).toBeGreaterThanOrEqual(2);
  });

  it('never opens, starts or ends on the crest of a ridge', () => {
    const draft = flat(8);
    const gap = draft.board.at(5, 0);
    const crest = new Set<number>();
    onRow(draft, 0, (i) => {
      if (i === gap) return;
      crest.add(i);
      draft.level[i] = 4;
    });
    // Also a crest on the middle of the south start row.
    crest.add(draft.board.at(-2, 5));
    draft.ridge = { across: true, crest, passes: new Set([gap]), foot: [] };
    openLanes(draft);
    expect(draft.lanes.flat().filter((i) => crest.has(i))).toEqual([]);
    expect([...crest].filter((i) => draft.level[i] === 4)).toHaveLength(
      crest.size - 1,
    );
    expect(draft.lanes.every((lane) => lane.includes(gap))).toBe(true);
  });
});

describe('the ends of a lane', () => {
  it.each([
    ['north', -5],
    ['south', 5],
  ])('are never on a %s start row under water or on a crest', (_, row) => {
    const deep = flat(8);
    onRow(deep, row, (i) => (deep.depth[i] = 2));
    openLanes(deep);
    expect(deep.lanes).toEqual([]);

    const high = flat(8);
    const crest = new Set<number>();
    onRow(high, row, (i) => crest.add(i));
    high.ridge = { across: true, crest, passes: new Set(), foot: [] };
    openLanes(high);
    expect(high.lanes).toEqual([]);
  });

  it('pay 4 more for a step onto the edge of the board', () => {
    const draft = flat(5);
    const steps = stepsOn(hexesOf(draft), hexagonOf(5), 'wheeled');
    const price = openingPrice(draft, steps);
    const from = draft.board.at(2, -4);
    const inner = price(from, draft.board.at(2, -3));
    expect(price(from, draft.board.at(2, -5))).toBe(inner + 4);
  });
});

describe('lanes and still water', () => {
  /** A lake on flat ground with a level bottom step from row -2 to row 2. */
  const lakeAcross = (dryFrom: number) => {
    const draft = newDraft(
      TRIAL_SITES.plain!.lake!,
      hexagonOf(8),
      new SeededRandom(1),
    );
    const { board, depth } = draft;
    for (let i = 0; i < board.count; i++)
      if (Math.abs(board.r[i]!) <= 2 && board.u[i]! < dryFrom)
        depth[i] = 3 - Math.abs(board.r[i]!);
    return draft;
  };

  it('fords deep water without a step over 1 in the bottom', () => {
    const draft = lakeAcross(Infinity);
    openLanes(draft);
    expect(draft.fords.size).toBeGreaterThan(0);
    expect(waterFaults(draft)).toEqual([]);
  });

  it('goes round a lake and leaves it as it was', () => {
    const draft = lakeAcross(6);
    const before = [...draft.depth];
    openLanes(draft);
    joinRows(draft);
    expect(draft.lanes).toHaveLength(2);
    expect([...draft.depth]).toEqual(before);
    expect(wheelWays(draft)).toBeGreaterThanOrEqual(1);
  });
});

describe('joinRows', () => {
  it('joins a shut-in start row to the ground across the field', () => {
    const draft = flat(8);
    // A cliff behind which the whole south start row lies.
    onRow(draft, 4, (i) => (draft.level[i] = 3));
    expect(reached(draft, 5)).toBe(0);
    joinRows(draft);
    const row = range(draft.board.count).filter(
      (i) => isStart(draft.board, i, 1) && draft.depth[i] === DRY,
    );
    expect(reached(draft, 5)).toBeGreaterThan(row.length * 0.45);
  });

  it('leaves alone a map whose rows are joined', () => {
    const draft = flat(8);
    onRow(draft, 0, (i) => i % 2 || (draft.woods[i] = 2));
    const before = [...draft.woods];
    joinRows(draft);
    expect([...draft.woods]).toEqual(before);
  });
});

describe('uneven', () => {
  it('is 0 on flat ground', () => {
    expect(uneven(flat(8))).toBe(0);
  });

  describe.each([
    ['south', 1],
    ['north', -1],
  ])('with everything on the %s side', (_, side) => {
    it.each([
      ['height', (d: IBattlefieldDraft, i: number) => (d.level[i] = 3)],
      ['trees', (d: IBattlefieldDraft, i: number) => (d.woods[i] = 1)],
      ['water', (d: IBattlefieldDraft, i: number) => (d.depth[i] = 1)],
    ])('is over 1 by %s', (_, give) => {
      const draft = flat(8);
      for (let i = 0; i < draft.board.count; i++)
        if (draft.board.r[i]! * side > 0) give(draft, i);
      expect(uneven(draft)).toBeGreaterThan(1);
    });
  });

  it('counts a difference of 0.6 levels as half', () => {
    const draft = flat(8);
    const rows = range(draft.board.count).filter((i) => {
      const r = draft.board.r[i]!;
      return r !== 0 && Math.abs(r) <= 8;
    });
    const south = rows.filter((i) => draft.board.r[i]! > 0);
    // Six tenths of one side one level up.
    south
      .slice(0, Math.round(south.length * 0.6))
      .forEach((i) => (draft.level[i] = 1));
    expect(uneven(draft)).toBeCloseTo(0.5, 1);
  });
});
