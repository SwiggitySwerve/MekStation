/**
 * What the landform shapes are built from: directions across the board, a
 * winding line from edge to edge, hills, noise, steep patches and grown ones.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';

import { startRowOf } from '@/utils/gameplay/deployRows';
import { OpenNodeHeap } from '@/utils/gameplay/movement/pathfinding';

import {
  type IBattlefieldBoard,
  cheapestWay,
  nearestTo,
  noiseField,
  withoutLoops,
} from '../board';
import {
  type IBattlefieldDraft,
  DRY,
  between,
  clamp,
  isNearEnd,
  isStart,
  pick,
  range,
} from '../draft';

/**
 * Most levels between neighbours on a rectangle. The tilted table view sets the
 * height of every level by the highest step of the map, so one higher cliff
 * would flatten it all.
 */
export const CLIFF = 4;

/** Along the rows, across them, and 30 degrees to either side of both. */
export type Direction = readonly [number, number];
export const ACROSS_THE_FIELD: readonly Direction[] = [
  [1, 0],
  [0.866, 0.5],
  [0.866, -0.5],
];
export const SIDE_TO_SIDE: readonly Direction[] = [
  [0, 1],
  [0.5, 0.866],
  [-0.5, 0.866],
];
/**
 * Down the length of a long board, slanting less than SIDE_TO_SIDE: over so
 * many rows a stronger slant would cancel the bends.
 */
export const DOWN_THE_LENGTH: readonly Direction[] = [
  [0, 1],
  [0.2, 0.98],
  [-0.2, 0.98],
];
/** To a flank, turned by at most 15 degrees, so both rows reach the sea. */
export const FLANKS: readonly Direction[] = [
  [1, 0],
  [0.966, 0.259],
  [0.966, -0.259],
];

/** How far along a course, 1 at its start and -1 at its end, and how far off. */
type Turn = readonly [along: number, off: number];

/**
 * Where a course of `swings` bends turns: `bend` hexes at most to one side and
 * then to the other, never at the same places. A course of two bends also
 * passes near the middle, by the `room` to each side of it.
 */
function turns(
  random: SeededRandom,
  way: number,
  swings: number,
  bend: number,
  room: number,
): Turn[] {
  if (swings <= 2)
    return [
      [way * between(random, 0.4, 0.6), bend * between(random, 0.5, 1)],
      [0, between(random, -0.12, 0.12) * room],
      [-way * between(random, 0.4, 0.6), -bend * between(random, 0.5, 1)],
    ];
  return range(swings).map((n) => [
    // A bend close to an end would leave no rows to come back from it.
    way * 0.85 * (1 - (2 * (n + between(random, 0.35, 0.65))) / swings),
    (n % 2 ? -bend : bend) * between(random, 0.6, 1),
  ]);
}

/**
 * A winding line of hexes from edge to edge: with two bends on a hexagon, and
 * on a rectangle with more the longer it is against its breadth. `extra` adds
 * to the price of a hex, so that the line can keep to low ground. The line
 * leaves the hexes for which `within` is true only where it has to. With a
 * `plan` the line runs about a `middle` off that of the board and has that many
 * `swings`, each of `bend` hexes at most, whatever `wiggle` says.
 */
export function course(
  draft: IBattlefieldDraft,
  [du, dv]: Direction,
  wiggle: number,
  extra: (i: number) => number = () => 0,
  within: (i: number) => boolean = () => true,
  plan?: {
    readonly middle: number;
    readonly swings: number;
    readonly bend: number;
  },
): number[] {
  const { board, random } = draft;
  const { halfWide, halfLong } = board;
  const noise = noiseField(board, random, 3);
  const middle = plan?.middle ?? 0;
  const point = (along: number, aside: number) => {
    const off = aside + middle;
    return [
      along * du * halfWide - dv * off,
      along * dv * halfLong + du * off,
    ] as const;
  };
  const way = random.next() < 0.5 ? 1 : -1;
  // What a course has to each side of it, and how often that goes into it.
  const room = Math.min(halfWide, halfLong);
  const run = Math.abs(dv) > Math.abs(du) ? halfLong : halfWide;
  const bend =
    (random.next() < 0.5 ? 1 : -1) * (plan ? plan.bend : wiggle * room);
  const swings = plan?.swings ?? Math.round((2 * run) / room);
  const edge = (along: number) =>
    nearestTo(
      board,
      ...point(along * 1.2, between(random, -0.3, 0.3) * room),
      (i) => board.onEdge[i]! && within(i),
    );
  const stops = [
    edge(way),
    ...turns(random, way, swings, bend, room).map((at) =>
      nearestTo(board, ...point(...at), within),
    ),
    edge(-way),
  ];
  const finish = stops.at(-1)!;
  // Cheap where the noise is low; the edge and the start rows cost more.
  const cost = (_: number, to: number) => {
    const rough = 1 + clamp(noise[to]!, -1, 1);
    return (
      0.6 +
      rough * rough * 1.5 +
      (board.onEdge[to] && to !== finish ? 6 : 0) +
      (isStart(board, to) ? 1 : 0) +
      (isNearEnd(board, to) ? 5 : 0) +
      (within(to) ? 0 : 12) +
      extra(to)
    );
  };
  const line = [stops[0]!];
  for (const stop of stops.slice(1))
    line.push(
      ...cheapestWay(board, [line.at(-1)!], (i) => i === stop, cost)!.slice(1),
    );
  return withoutLoops(board, line);
}

/** Rises in the height of the ground: cones, the highest of them counting. */
export function addHills(
  draft: IBattlefieldDraft,
  count: number,
  top: number,
  size: number,
): void {
  const { board, random } = draft;
  // In pairs on opposite sides of the middle, so neither side gets them all.
  for (let pair = 0; pair < count / 2; pair++) {
    const u = between(random, -0.9, 0.9) * board.halfWide;
    const v = between(random, 0.05, 0.8) * board.halfLong;
    for (const side of [1, -1]) {
      const hu = side * u + between(random, -2, 2);
      const hv = side * v + between(random, -1.5, 1.5);
      const high = top * between(random, 0.65, 1);
      const wide = size * between(random, 0.8, 1.3);
      const stretch = between(random, 0.6, 1);
      for (let i = 0; i < board.count; i++) {
        const x = (board.u[i]! - hu) * stretch;
        const y = board.v[i]! - hv;
        const near = 1 - (x * x + y * y) / (wide * wide);
        if (near > 0)
          draft.height[i] = Math.max(
            draft.height[i]!,
            high * near * (2 - near),
          );
      }
    }
  }
}

/** Adds smooth noise of patches `width` hexes wide to the height. */
export function addNoise(
  draft: IBattlefieldDraft,
  width: number,
  amount: number,
): void {
  const noise = noiseField(draft.board, draft.random, width);
  for (let i = 0; i < draft.board.count; i++)
    draft.height[i]! += noise[i]! * amount;
}

/** Raises the step limit to `limit` where a noise field is above `above`. */
export function steepParts(
  draft: IBattlefieldDraft,
  limit: number,
  above: number,
): void {
  const noise = noiseField(draft.board, draft.random, 4);
  for (let i = 0; i < draft.board.count; i++)
    if (noise[i]! > above) draft.limit[i] = Math.max(draft.limit[i]!, limit);
}

/** A direction of the plane as a vector of length 1: any one, all alike. */
export function bearing(random: SeededRandom): Direction {
  for (;;) {
    const du = between(random, -1, 1);
    const dv = between(random, -1, 1);
    const long = du * du + dv * dv;
    if (long > 0.04 && long <= 1)
      return [du / Math.sqrt(long), dv / Math.sqrt(long)];
  }
}

/** The radius of a circle of `count` hexes, whose centres are one apart. */
export const patchRadius = (count: number): number => Math.sqrt(count * 0.2757);

/**
 * The price of a hex in an oval patch around a point: below 1 about inside the
 * size asked for. `stretch` is how much longer than wide it is, along `axis`.
 */
export function oval(
  board: IBattlefieldBoard,
  [u, v]: readonly [number, number],
  [du, dv]: Direction,
  stretch: number,
  count: number,
): (i: number) => number {
  const size = patchRadius(count);
  return (i) => {
    const x = board.u[i]! - u;
    const y = board.v[i]! - v;
    const along = x * du + y * dv;
    const across = y * du - x * dv;
    return (
      Math.sqrt((along * along) / stretch + across * across * stretch) / size
    );
  };
}

/**
 * A broken rise: a thin line of hexes from flank to flank with gaps in it, so
 * that it cuts sight and can be walked through, raised by `raise`. It takes no
 * hex on a start row, behind one or just before, nor one `may` refuses.
 */
export function brokenRise(
  draft: IBattlefieldDraft,
  at: readonly [number, number],
  may: (i: number) => boolean = () => true,
): void {
  const { board, random } = draft;
  const row = startRowOf('player', board.size);
  const open = (i: number) => Math.abs(board.r[i]!) < row - 1 && may(i);
  const count = Math.round(board.halfWide * 1.4);
  const axis = pick(random, ACROSS_THE_FIELD);
  const price = oval(board, at, axis, 7, count);
  const offset = random.nextInt(4);
  const line = patch(
    board,
    nearestTo(board, at[0], at[1], open),
    count,
    price,
    open,
  ).filter((i) => {
    const along = board.u[i]! * axis[0] + board.v[i]! * axis[1];
    return (((Math.floor(along) + offset) % 4) + 4) % 4 !== 0;
  });
  raise(draft, line);
}

/**
 * Raises these hexes two levels above the ground beside them. The dry ground
 * beside them is levelled to the average there, so that the rise does not stack
 * on a hump.
 */
export function raise(draft: IBattlefieldDraft, line: readonly number[]): void {
  const { board, height } = draft;
  const on = new Set(line);
  const beside = line.flatMap((i) => board.near[i]!.filter((n) => !on.has(n)));
  const around = [...line, ...beside];
  const foot = Math.round(
    around.reduce((sum, i) => sum + height[i]!, 0) / around.length,
  );
  for (const i of beside)
    if (draft.depth[i] === DRY && !draft.bed[i]) height[i] = foot;
  for (const i of line) {
    height[i] = foot + 2;
    draft.limit[i] = Math.max(draft.limit[i]!, 2);
  }
}

/**
 * Up to `count` hexes that touch each other, grown from `from`: each time the
 * cheapest hex beside them. A hex that may not join is passed by; `may` is
 * asked once, as the hex is about to join.
 */
export function patch(
  board: IBattlefieldBoard,
  from: number,
  count: number,
  price: (i: number) => number,
  may: (i: number) => boolean = () => true,
): number[] {
  const out: number[] = [];
  const seen = new Set([from]);
  const heap = new OpenNodeHeap<{ f: number; seq: number; at: number }>();
  let seq = 0;
  heap.push({ f: price(from), seq: seq++, at: from });
  for (let node = heap.pop(); node && out.length < count; node = heap.pop()) {
    if (!may(node.at)) continue;
    out.push(node.at);
    for (const n of board.near[node.at]!)
      if (!seen.has(n)) {
        seen.add(n);
        heap.push({ f: price(n), seq: seq++, at: n });
      }
  }
  return out;
}

/**
 * Raises what lies lower than all ways to it from the hex `from`, on the open
 * ground, until it is at most one level below the lowest of them: no hollow is
 * closed in.
 */
export function fillHollows(
  { board, height }: IBattlefieldDraft,
  from: number,
): void {
  const seen = new Uint8Array(board.count);
  const heap = new OpenNodeHeap<{ f: number; seq: number; at: number }>();
  let seq = 0;
  const reach = (at: number, f: number) => {
    seen[at] = 1;
    heap.push({ f, seq: seq++, at });
  };
  reach(from, 0);
  for (let node = heap.pop(); node; node = heap.pop())
    for (const n of board.near[node.at]!) {
      if (seen[n]) continue;
      height[n] = Math.max(height[n]!, node.f - 1);
      reach(n, Math.max(height[n]!, node.f));
    }
}
