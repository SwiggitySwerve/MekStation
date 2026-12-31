/**
 * The water of a map: the rivers, with their course cut into the ground, a side
 * stream and fords, the lake, and the check that water obeys nature.
 */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import {
  cheapestWay,
  hexGap,
  nearestTo,
  noiseField,
  spreadFrom,
  withoutLoops,
} from './board';
import {
  type IBattlefieldDraft,
  DRY,
  between,
  clamp,
  isStart,
  parts,
  pick,
  range,
} from './draft';
import { ACROSS_THE_FIELD, SIDE_TO_SIDE } from './shapes/shapeTools';

/** Whether the site has a river: flowing, frozen or a dry bed. */
export const isRiver = ({ water }: ISiteProfile): boolean =>
  water === 'river' || water === 'frozen_river' || water === 'dry_bed';

/**
 * The course of a river the shape did not lay: from edge to edge through a hex
 * near the middle, along low ground, keeping off the edge and the start rows.
 */
function findRiver(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  const wander = noiseField(board, random, 4);
  const low = (_: number, to: number) =>
    1 +
    Math.max(0, draft.height[to]!) * 1.5 +
    (1 + wander[to]!) * 1.5 +
    (board.onEdge[to] ? 6 : 0) +
    (isStart(board, to) ? 2 : 0);
  const [du, dv] = pick(random, [...ACROSS_THE_FIELD, ...SIDE_TO_SIDE]);
  const reach = board.radius * 1.2;
  const end = (way: 1 | -1) =>
    nearestTo(
      board,
      way * du * reach,
      way * dv * reach,
      (i) => board.onEdge[i]!,
    );
  const finish = end(-1);
  const middle = nearestTo(
    board,
    between(random, -2, 2),
    between(random, -2, 2),
  );
  const first = cheapestWay(board, [end(1)], (i) => i === middle, low)!;
  const second = cheapestWay(board, [middle], (i) => i === finish, low)!;
  draft.rivers.push(withoutLoops(board, [...first, ...second.slice(1)]));
}

/**
 * Lets the floor along `line` fall in one or two steps, raising the ground of
 * every hex by the step of the line hex nearest to it. Returns the level of the
 * water at each hex of the line.
 */
function fallAlong(
  draft: IBattlefieldDraft,
  line: readonly number[],
): number[] {
  const { board, random } = draft;
  const drop = board.radius <= 8 ? 1 : 1 + random.nextInt(2);
  const steps = Array.from({ length: drop }, (_, n) =>
    Math.floor(((n + between(random, 0.2, 0.8)) / drop) * line.length),
  );
  const surface = line.map((_, at) => steps.filter((step) => step > at).length);
  // The land beside it rises with it.
  const { owner } = spreadFrom(board, line);
  for (let i = 0; i < board.count; i++) draft.height[i]! += surface[owner[i]!]!;
  return surface;
}

/**
 * Cuts a river, or a dry bed, into the ground. Its surface only ever steps
 * down, one level at a time. Without `fall` it lies a level under the ground,
 * not below level 0 nor below the water or bed it joins.
 */
function cutRiver(
  draft: IBattlefieldDraft,
  line: readonly number[],
  broad: number,
  fall?: number[],
): void {
  const { board, random, site } = draft;
  const wet = site.water !== 'dry_bed';
  const mouth = Math.round(draft.height[line.at(-1)!]!);
  const joins =
    draft.depth[line.at(-1)!] !== DRY || draft.bed[line.at(-1)!] === 1;
  const surface =
    fall ??
    line.map((i) =>
      Math.max(joins ? mouth : 0, Math.round(draft.height[i]!) - 1),
    );
  for (let i = 1; i < surface.length; i++)
    surface[i] = Math.min(surface[i]!, surface[i - 1]!);
  for (let i = surface.length - 2; i >= 0; i--)
    surface[i] = Math.min(surface[i]!, surface[i + 1]! + 1);

  const wide = noiseField(board, random, 5);
  const isNew = (i: number) => draft.depth[i] === DRY && !draft.bed[i];
  const cells = new Map<number, number>();
  line.forEach((i, at) => {
    if (isNew(i)) cells.set(i, surface[at]!);
  });
  const own = new Set(line);
  line.forEach((i, at) => {
    // Grows broader downstream; the added hexes have the level of this one.
    const grown = broad + (at / line.length) * 0.5 + wide[i]! * 0.7;
    const extra = grown > 1.2 ? 2 : grown > 0.6 ? 1 : 0;
    board.near[i]!.filter((n) => !cells.has(n) && isNew(n) && !own.has(n))
      .toSorted((x, y) => wide[y]! - wide[x]!)
      .slice(0, extra)
      .forEach((n) => cells.set(n, surface[at]!));
  });
  for (const [i, level] of cells) {
    draft.height[i] = level;
    draft.limit[i] = 1;
    if (wet) draft.depth[i] = 1;
    else draft.bed[i] = 1;
  }
  // On the larger boards a hex with water all round is deeper.
  if (wet && board.radius > 8)
    for (const i of cells.keys())
      if (board.near[i]!.every((n) => draft.depth[n] !== DRY))
        draft.depth[i] = 2;
}

/** Up to three fords in the part of the map where the battle is. */
function addFords(draft: IBattlefieldDraft, line: readonly number[]): void {
  const { board, random } = draft;
  const apart = Math.max(6, Math.floor(board.radius * 0.7));
  const middle = line.reduce(
    (best, i, at) =>
      hexGap(board, i, nearestTo(board, 0, 0)) <
      hexGap(board, line[best]!, nearestTo(board, 0, 0))
        ? at
        : best,
    0,
  );
  const first = middle + random.nextInt(5) - 2;
  for (const at of [first, first - apart, first + apart]) {
    const i = line[at];
    if (i === undefined || board.onEdge[i] || draft.depth[i]! < 1) continue;
    // Across the river: this hex and the ones the river is broader by.
    ford(draft, [
      i,
      ...board.near[i]!.filter((n) => draft.depth[n]! > 0 && !line.includes(n)),
    ]);
  }
}

/** Shallow water in these hexes, and at most depth 1 beside them. */
function ford(draft: IBattlefieldDraft, across: readonly number[]): void {
  for (const i of across) {
    draft.depth[i] = 0;
    draft.fords.add(i);
    for (const n of draft.board.near[i]!)
      draft.depth[n] = Math.min(draft.depth[n]!, 1);
  }
}

/** A side stream from higher ground down to the river. */
function sideStream(draft: IBattlefieldDraft, river: readonly number[]): void {
  const { board, random } = draft;
  const { gap } = spreadFrom(board, river);
  const springs = range(board.count).filter(
    (i) => gap[i]! >= 5 && !board.onEdge[i] && draft.depth[i] === DRY,
  );
  if (springs.length === 0) return;
  const wander = noiseField(board, random, 3);
  const line = cheapestWay(
    board,
    [pick(random, springs)],
    (i) => river.includes(i),
    (_, to) =>
      1 +
      Math.max(0, draft.height[to]!) * 0.8 +
      (1 + wander[to]!) * 1.5 +
      (board.onEdge[to] ? 6 : 0) +
      (isStart(board, to) ? 2 : 0),
  );
  if (!line) return;
  const stream = withoutLoops(board, line);
  draft.rivers.push(stream);
  cutRiver(draft, stream, -0.6);
}

/**
 * Cuts the river whose course the shape laid, or one found along low ground,
 * maybe with a side stream, and lays fords where there is water. The floor of a
 * course the shape laid falls along the river.
 */
export function rivers(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const flatFloor = draft.rivers.length > 0;
  if (!flatFloor) findRiver(draft);
  const main = draft.rivers[0]!;
  const broad =
    site.landform === 'mountains'
      ? -0.4
      : board.radius <= 8
        ? 0.2
        : board.radius <= 12
          ? 0.6
          : 1;
  cutRiver(draft, main, broad, flatFloor ? fallAlong(draft, main) : undefined);
  if (
    board.radius > 8 &&
    site.landform !== 'canyon' &&
    site.landform !== 'mountains' &&
    random.next() < 0.65
  )
    sideStream(draft, main);
  if (site.water !== 'dry_bed')
    for (const line of draft.rivers) addFords(draft, line);
}

/**
 * A lake to one side of the middle. All of it has one level, a level under the
 * lower quarter of the ground it covers and not below 0. It is 1 deep at the
 * shore and deeper away from it, up to 3.
 */
export function lake(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  const R = board.radius;
  const u = (random.next() < 0.5 ? 1 : -1) * between(random, 0.25, 0.55) * R;
  const v = between(random, -0.12, 0.12) * R;
  const size = Math.min(5.5, R * between(random, 0.28, 0.38));
  const shore = noiseField(board, random, 4);
  const inOval = (i: number) => {
    const x = board.u[i]! - u;
    const y = board.v[i]! - v;
    return (x * x * 0.7 + y * y) / (size * size) + shore[i]! * 0.45 < 1;
  };
  // The noise may tear pieces off: only the largest is the lake.
  const [body = []] = parts(board, inOval).toSorted(
    (x, y) => y.length - x.length,
  );
  if (body.length === 0) return;
  const heights = body.map((i) => draft.height[i]!).toSorted((x, y) => x - y);
  const level = Math.max(
    0,
    Math.round(heights[Math.floor(heights.length / 4)]!) - 1,
  );
  const inside = new Set(body);
  const { gap } = spreadFrom(
    board,
    range(board.count).filter((i) => !inside.has(i)),
  );
  for (const i of body) {
    draft.height[i] = level;
    draft.limit[i] = 1;
    draft.depth[i] = clamp(gap[i]!, 1, 3);
  }
}

/** Water that breaks a rule of nature. Empty when all is well. */
export function waterFaults(draft: IBattlefieldDraft): string[] {
  const { board, depth, level } = draft;
  const faults: string[] = [];
  for (const line of draft.rivers)
    for (let at = 1; at < line.length; at++) {
      if (hexGap(board, line[at]!, line[at - 1]!) !== 1)
        faults.push('gap in a river');
      if (level[line[at]!]! > level[line[at - 1]!]!)
        faults.push('uphill river');
    }
  for (let i = 0; i < board.count; i++) {
    if (depth[i] === DRY) continue;
    for (const n of board.near[i]!) {
      if (depth[n] === DRY) {
        if (level[n]! < level[i]!) faults.push('water above its bank');
      } else if (Math.abs(depth[n]! - depth[i]!) > 1)
        faults.push('bottom step over 1');
    }
  }
  return faults;
}
