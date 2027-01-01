import { SeededRandom } from '@/simulation/core/SeededRandom';
import { AXIAL_DIRECTION_DELTAS } from '@/types/gameplay/HexGridInterfaces';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import {
  type IBattlefieldBoard,
  boardOf,
  cheapestWay,
  hexGap,
  nearestTo,
  noiseField,
  spreadFrom,
  withoutLoops,
  coordOf,
  straightest,
} from '../board';
import { mixSeed } from '../mixSeed';

const every = (board: IBattlefieldBoard) =>
  Array.from({ length: board.count }, (_, i) => i);

const indexOf = (board: IBattlefieldBoard, q: number, r: number) =>
  board.at(q, r);

/** The price of the cheapest way, found by walking every way without a loop. */
function cheapestPrice(
  board: IBattlefieldBoard,
  from: number,
  to: number,
  cost: (from: number, to: number) => number,
): number {
  let best = Infinity;
  const seen = new Set([from]);
  const walk = (at: number, paid: number) => {
    if (paid >= best) return;
    if (at === to) {
      best = paid;
      return;
    }
    for (const next of board.near[at]!) {
      if (seen.has(next)) continue;
      seen.add(next);
      walk(next, paid + cost(at, next));
      seen.delete(next);
    }
  };
  walk(from, 0);
  return best;
}

describe('boardOf', () => {
  it.each([
    [5, 91],
    [8, 217],
    [12, 469],
    [17, 919],
  ])('radius %i has %i hexes and six neighbours by direction', (radius, n) => {
    const board = boardOf(hexagonOf(radius));
    expect(board.count).toBe(n);
    expect(boardOf(hexagonOf(radius))).toBe(board);
    expect(board.beside).toHaveLength(n * 6);

    const wrong: string[] = [];
    for (const i of every(board)) {
      AXIAL_DIRECTION_DELTAS.forEach((delta, k) => {
        const j = board.beside[i * 6 + k]!;
        const q = board.q[i]! + delta.q;
        const r = board.r[i]! + delta.r;
        const onBoard =
          Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= radius;
        if (!onBoard) {
          if (j !== -1) wrong.push(`${i}/${k} leaves the board`);
          return;
        }
        if (board.q[j] !== q || board.r[j] !== r)
          wrong.push(`${i}/${k} is not one step that way`);
        if (board.beside[j * 6 + ((k + 3) % 6)] !== i)
          wrong.push(`${i}/${k} does not lead back`);
      });
      const listed = [...board.beside.slice(i * 6, i * 6 + 6)].filter(
        (j) => j >= 0,
      );
      expect(board.near[i]).toEqual(listed);
      expect(board.onEdge[i]).toBe(listed.length < 6);
    }
    expect(wrong).toEqual([]);
  });

  it('has one v for a row, growing with it, and u along the row', () => {
    const board = boardOf(hexagonOf(8));
    for (const i of every(board))
      for (const j of every(board)) {
        if (board.r[i] === board.r[j]) expect(board.v[i]).toBe(board.v[j]);
        if (board.r[i]! < board.r[j]!)
          expect(board.v[i]!).toBeLessThan(board.v[j]!);
      }
    for (const i of every(board))
      expect(board.u[i]).toBe(board.q[i]! + board.r[i]! / 2);
  });

  it('counts the steps between two hexes and finds the nearest hex', () => {
    const board = boardOf(hexagonOf(5));
    const middle = indexOf(board, 0, 0);
    expect(hexGap(board, middle, indexOf(board, 2, -5))).toBe(5);
    expect(hexGap(board, indexOf(board, -3, 0), indexOf(board, 3, 0))).toBe(6);
    expect(nearestTo(board, 0, 0)).toBe(middle);
    expect(nearestTo(board, 100, 0)).toBe(indexOf(board, 5, 0));
    const edge = nearestTo(board, 0, 0, (i) => board.onEdge[i]!);
    const span = (i: number) => board.u[i]! ** 2 + board.v[i]! ** 2;
    expect(board.onEdge[edge]).toBe(true);
    expect(span(edge)).toBe(
      Math.min(
        ...every(board)
          .filter((i) => board.onEdge[i])
          .map(span),
      ),
    );
  });
});

describe('cheapestWay', () => {
  const board = boardOf(hexagonOf(2));
  const start = indexOf(board, -2, 0);
  const goal = indexOf(board, 2, 0);
  const dear = indexOf(board, 1, 0);
  // Cheap to enter and dear to leave, so the first way found to the goal
  // runs through it and is not the cheapest.
  const cost = (from: number) => (from === dear ? 10 : 1);

  it('finds the cheapest of all ways round a dear hex', () => {
    const way = cheapestWay(board, [start], (i) => i === goal, cost)!;
    expect(way[0]).toBe(start);
    expect(way.at(-1)).toBe(goal);
    let paid = 0;
    for (let at = 1; at < way.length; at++) {
      expect(board.near[way[at - 1]!]).toContain(way[at]);
      paid += cost(way[at - 1]!);
    }
    expect(paid).toBe(cheapestPrice(board, start, goal, cost));
    expect(way).not.toContain(dear);
  });

  it('starts from whichever start is nearest the goal', () => {
    const near = indexOf(board, 2, -1);
    expect(
      cheapestWay(
        board,
        [start, near],
        (i) => i === goal,
        () => 1,
      ),
    ).toEqual([near, goal]);
  });

  it('has no way through a wall that closes the board', () => {
    const walled = (_: number, to: number) =>
      board.q[to] === 0 ? Infinity : 1;
    expect(cheapestWay(board, [start], (i) => i === goal, walled)).toBeNull();
  });
});

describe('spreadFrom', () => {
  it.each([5, 12])(
    'counts steps to the nearest source, radius %i',
    (radius) => {
      const board = boardOf(hexagonOf(radius));
      const sources = [0, 0, 17, board.count - 9];
      const { gap, owner } = spreadFrom(board, sources);
      for (const i of every(board)) {
        expect(gap[i]).toBe(
          Math.min(...sources.map((s) => hexGap(board, i, s))),
        );
        expect(hexGap(board, i, sources[owner[i]!]!)).toBe(gap[i]);
      }
    },
  );
});

describe('withoutLoops', () => {
  it('cuts the corner of a course that comes back beside itself', () => {
    const board = boardOf(hexagonOf(2));
    const way = [
      indexOf(board, 0, 0),
      indexOf(board, 1, -1),
      indexOf(board, 1, 0),
      indexOf(board, 2, 0),
    ];
    expect(withoutLoops(board, way)).toEqual([way[0], way[2], way[3]]);
  });

  it('ends a course that returns to its start there', () => {
    const board = boardOf(hexagonOf(2));
    const [a, b] = [board.at(0, 0), board.at(1, 0)];
    expect(withoutLoops(board, [a, b, a])).toEqual([a]);
  });
});

describe('at and coordOf', () => {
  it('turn a coordinate into an index and back', () => {
    const board = boardOf(hexagonOf(3));
    for (const i of every(board)) {
      const { q, r } = coordOf(board, i);
      expect([q, r]).toEqual([board.q[i], board.r[i]]);
      expect(board.at(q, r)).toBe(i);
    }
    expect(board.at(4, 0)).toBe(-1);
    expect(board.at(3, 1)).toBe(-1);
  });
});

describe('noiseField', () => {
  const field = () =>
    noiseField(boardOf(hexagonOf(8)), new SeededRandom(12345), 3);

  it('gives the same field for the same seed, whatever was made between', () => {
    const first = field();
    noiseField(boardOf(hexagonOf(12)), new SeededRandom(7), 5, 3);
    expect(field()).toEqual(first);
    // The value of the prototype for this seed.
    expect(identitySeed(first.join(','))).toBe(3295945561);
  });
});

describe('mixSeed', () => {
  it('differs between neighbouring seeds and between neighbouring tries', () => {
    const mixed = new Set<number>();
    for (let seed = 0; seed < 100; seed++)
      for (let step = 0; step < 100; step++) mixed.add(mixSeed(seed, step));
    expect(mixed.size).toBe(10_000);
  });

  it('gives the values of the prototype', () => {
    expect([
      mixSeed(0, 0),
      mixSeed(1, 0),
      mixSeed(0, 1),
      mixSeed(4294967295, 7),
    ]).toEqual([301794027, 2980047484, 3140136926, 3610910960]);
  });
});

describe('straightest', () => {
  const board = boardOf(hexagonOf(8));
  const line = (hexes: readonly (readonly [number, number])[]) =>
    hexes.map(([q, r]) => board.at(q, r));

  it('is the whole of a line along a row, or zigzagging between two', () => {
    const row = line([-3, -2, -1, 0, 1, 2, 3].map((q) => [q, 0] as const));
    expect(straightest(board, row)).toBeCloseTo(6, 5);
    // Down the board, to the left and right in turn.
    const down = line([
      [0, -2],
      [0, -1],
      [-1, 0],
      [-1, 1],
      [-2, 2],
    ]);
    expect(straightest(board, down)).toBeCloseTo(4 * 0.8660254, 5);
  });

  it('ends at a bend', () => {
    const bent = line([
      [-4, 0],
      [-3, 0],
      [-2, 0],
      [-1, 0],
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
    ]);
    expect(straightest(board, bent)).toBeLessThan(5.5);
    expect(straightest(board, bent)).toBeGreaterThanOrEqual(4);
  });
});
