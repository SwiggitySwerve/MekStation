/**
 * The rivers of a map: their course cut into the ground, a side stream and
 * fords. Also the sea of a coast or of islands, and what every water of a map
 * keeps to: how a ford is made and the check that water obeys nature.
 */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { startRowOf } from '@/utils/gameplay/deployRows';

import {
  cheapestWay,
  hexGap,
  nearestTo,
  noiseField,
  spreadFrom,
  straightest,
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
  wetHexes,
} from './draft';
import { ACROSS_THE_FIELD, SIDE_TO_SIDE, course } from './shapes/shapeTools';

/** Whether the site has a river: flowing, frozen or a dry bed. */
export const isRiver = ({ water }: ISiteProfile): boolean =>
  water === 'river' || water === 'frozen_river' || water === 'dry_bed';

/** A body of sea of fewer hexes than this is a pond, and becomes land. */
const POND = 6;
/** A speck of fewer dry hexes than this goes under the sea. */
const SPECK = 3;

/**
 * Lays the sea, at level 0, on the hexes `isSea` says. A body of fewer than
 * POND of them stays land and a piece of fewer than SPECK dry hexes goes under.
 * The water is 1 deep beside land and one level deeper for every two hexes
 * farther from it, at most 4.
 */
export function sea(
  draft: IBattlefieldDraft,
  isSea: (i: number) => boolean,
): void {
  const { board, depth } = draft;
  for (let i = 0; i < board.count; i++) if (isSea(i)) depth[i] = 1;
  for (const pond of parts(board, (i) => depth[i] !== DRY))
    if (pond.length < POND) for (const i of pond) depth[i] = DRY;
  for (const speck of parts(board, (i) => depth[i] === DRY))
    if (speck.length < SPECK) for (const i of speck) depth[i] = 1;
  const { gap } = spreadFrom(
    board,
    range(board.count).filter((i) => depth[i] === DRY),
  );
  for (const i of wetHexes(draft)) {
    depth[i] = clamp(Math.floor((gap[i]! + 1) / 2), 1, 4);
    draft.height[i] = 0;
    draft.limit[i] = 1;
  }
}

/** Whether the site lies by a sea, open or frozen. */
export const isSea = ({ water }: ISiteProfile): boolean =>
  water === 'sea' || water === 'frozen_sea';

/** Whether the site has a lake, open or frozen. */
export const isLake = ({ water }: ISiteProfile): boolean =>
  water === 'lake' || water === 'frozen_lake';

/**
 * How often a course is drawn anew for having too long a straight stretch. On
 * the smallest board a third of them have one.
 */
const COURSES = 200;
/**
 * What a course pays for each level of a hex above the lowest ground, on top of
 * a step: enough to outweigh the winding in hill country.
 */
const HEIGHT_PRICE = 8;
/**
 * What a course pays on the smallest board on a start row, behind one and on
 * the two lines of hexes before one: a river there leaves a side too little
 * room to start. A larger board has the room, and there the price would push
 * rivers up into the hills.
 */
const START_PRICE = 20;

/**
 * The course of a river on a sea coast or an island: from one of the dry hexes
 * farthest from the sea, at the map's edge on a coast, down to the sea, keeping
 * low. None where no ground lies 4 hexes inland.
 */
function riverToSea(draft: IBattlefieldDraft): void {
  const { board, random, site, height, depth } = draft;
  const { gap } = spreadFrom(board, wetHexes(draft));
  const inland = range(board.count).filter(
    (i) => depth[i] === DRY && (site.landform === 'islands' || board.onEdge[i]),
  );
  const most = Math.max(...inland.map((i) => gap[i]!));
  if (most < 4) return;
  const wander = noiseField(board, random, 4);
  const line = cheapestWay(
    board,
    [
      pick(
        random,
        inland.filter((i) => gap[i]! >= most - 1),
      ),
    ],
    (i) => depth[i] !== DRY,
    (_, to) =>
      1 +
      Math.max(0, height[to]!) * HEIGHT_PRICE +
      (1 + wander[to]!) * 1.5 +
      (board.onEdge[to] ? 6 : 0) +
      (isStart(board, to) ? 2 : 0),
  );
  if (line) draft.rivers.push(withoutLoops(board, line));
}

/**
 * The course of a river the shape did not lay: from edge to edge, winding from
 * one side to the other on flat ground and keeping low where it is not. The
 * first course without a straight stretch longer than the radius; if each of
 * them has one, the course with the shortest.
 */
function findRiver(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  // A shape that laid a sea leaves one way for it to go.
  if (wetHexes(draft).length > 0) return riverToSea(draft);
  const nearStart =
    board.radius <= 5 ? startRowOf('player', board.radius) - 2 : Infinity;
  let best: number[] = [];
  let least = Infinity;
  for (let n = 0; n < COURSES && least > board.radius; n++) {
    const line = course(
      draft,
      pick(random, [...ACROSS_THE_FIELD, ...SIDE_TO_SIDE]),
      between(random, 0.35, 0.55),
      (i) =>
        Math.max(0, draft.height[i]!) * HEIGHT_PRICE +
        (Math.abs(board.r[i]!) >= nearStart ? START_PRICE : 0),
    );
    const straight = straightest(board, line);
    if (straight < least) {
      best = line;
      least = straight;
    }
  }
  draft.rivers.push(best);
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

/**
 * Raises the bottom around `from` until no water hex reached this way lies more
 * than one step below the water beside it.
 */
export function gradeBottom(
  draft: IBattlefieldDraft,
  from: readonly number[],
): void {
  const { board, depth } = draft;
  const waiting = [...from];
  for (const i of waiting) {
    if (depth[i] === DRY) continue;
    for (const n of board.near[i]!)
      if (depth[n]! > depth[i]! + 1) {
        depth[n] = depth[i]! + 1;
        waiting.push(n);
      }
  }
}

/**
 * Makes these hexes fords, with at most depth 1 beside them and a bottom that
 * falls away from there by one step at a time.
 */
export function ford(
  draft: IBattlefieldDraft,
  across: readonly number[],
): void {
  for (const i of across) {
    draft.depth[i] = 0;
    draft.fords.add(i);
    for (const n of draft.board.near[i]!)
      draft.depth[n] = Math.min(draft.depth[n]!, 1);
  }
  // The hexes beside them were lowered, so grading starts from those too.
  gradeBottom(draft, [
    ...across,
    ...across.flatMap((i) => draft.board.near[i]!),
  ]);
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
 * maybe with a side stream (none where it runs to a sea), and lays fords where
 * there is water. The floor of a course the shape laid falls along the river.
 * Nothing where a sea leaves no room for a river.
 */
export function rivers(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const flatFloor = draft.rivers.length > 0;
  if (!flatFloor) findRiver(draft);
  const main = draft.rivers[0];
  if (!main) return;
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
    // A side stream knows nothing of the sea, and would run uphill out of it.
    site.landform !== 'coast' &&
    site.landform !== 'islands' &&
    random.next() < 0.65
  )
    sideStream(draft, main);
  if (site.water !== 'dry_bed')
    for (const line of draft.rivers) addFords(draft, line);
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
