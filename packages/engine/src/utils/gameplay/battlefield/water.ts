/**
 * The rivers of a map: their course cut into the ground, a side stream and
 * fords. Also the sea of a coast or of islands, and what every water of a map
 * keeps to: how a ford is made and the check that water obeys nature.
 */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { startRowOf } from '@/utils/gameplay/deployRows';
import { OpenNodeHeap } from '@/utils/gameplay/movement/pathfinding';

import {
  type IBattlefieldBoard,
  cheapestWay,
  hexGap,
  isGreat,
  nearestTo,
  rowBeside,
  noiseField,
  spreadFrom,
  straightest,
  withoutLoops,
} from './board';
import {
  type IBattlefieldDraft,
  type IRidge,
  DRY,
  between,
  clamp,
  isFrozen,
  isNearEnd,
  isStart,
  parts,
  pick,
  range,
  rangeOf,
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

/** Courses drawn for the river of a range before the least straight is taken. */
const SPRING_COURSES = 20;

/**
 * The longest run of hexes of a line in which every step goes the same way.
 */
export function straightRun(
  board: IBattlefieldBoard,
  line: readonly number[],
): number {
  let most = 1;
  let run = 1;
  let last = -1;
  for (let at = 1; at < line.length; at++) {
    const way = wayTo(board, line[at - 1]!, line[at]!);
    run = way === last ? run + 1 : 2;
    last = way;
    most = Math.max(most, run);
  }
  return most;
}

/** Which of the six sides of `from` the hex `to` lies on. */
const wayTo = (board: IBattlefieldBoard, from: number, to: number): number =>
  Array.from(board.beside.subarray(from * 6, from * 6 + 6)).indexOf(to);

/**
 * Cheapest way from `start` to a goal that never takes a third step the same
 * way: a search over hex, direction and steps taken in it.
 */
function windingWay(
  board: IBattlefieldBoard,
  start: number,
  isGoal: (i: number) => boolean,
  cost: (to: number) => number,
): number[] | undefined {
  // A state is a hex, the way it was entered and whether that was twice.
  const stateOf = (i: number, way: number, twice: number) =>
    (i * 6 + way) * 2 + twice;
  const paid = new Map<number, number>();
  const came = new Map<number, number>();
  const heap = new OpenNodeHeap<{ f: number; seq: number; at: number }>();
  let seq = 0;
  const reach = (at: number, f: number, from: number) => {
    if (f >= (paid.get(at) ?? Infinity)) return;
    paid.set(at, f);
    came.set(at, from);
    heap.push({ f, seq: seq++, at });
  };
  const first = -1;
  for (let way = 0; way < 6; way++) {
    const next = board.beside[start * 6 + way]!;
    if (next >= 0) reach(stateOf(next, way, 0), cost(next), first);
  }
  for (let node = heap.pop(); node; node = heap.pop()) {
    if (node.f > paid.get(node.at)!) continue;
    const i = Math.floor(node.at / 12);
    if (isGoal(i)) {
      const out = [i];
      for (let at = came.get(node.at)!; at !== first; at = came.get(at)!)
        out.push(Math.floor(at / 12));
      return [start, ...out.reverse()];
    }
    const way = Math.floor(node.at / 2) % 6;
    for (let turn = 0; turn < 6; turn++) {
      const next = board.beside[i * 6 + turn]!;
      // Never back, and never three times the same way.
      if (next < 0 || turn === (way + 3) % 6) continue;
      if (turn === way && node.at % 2 === 1) continue;
      reach(
        stateOf(next, turn, turn === way ? 1 : 0),
        node.f + cost(next),
        node.at,
      );
    }
  }
  return undefined;
}

/** Whether a hex lies in the middle third of a start row or behind it. */
export function inFrontOfForces(board: IBattlefieldBoard, i: number): boolean {
  const row = rowBeside(board, i);
  return (
    Math.abs(board.r[i]!) >= row &&
    Math.abs(board.u[i]!) <= (board.radius - row / 2) / 3
  );
}

/**
 * The course of a river on a map with a range: from a spring in the foothills,
 * in front of the start rows, winding down to the edge. It keeps off the crest
 * and off the middle third of the rows, and pays to cross one elsewhere.
 */
function springRiver(draft: IBattlefieldDraft, ridge: IRidge): void {
  const { board, random, height } = draft;
  const foot = new Set(ridge.foot);
  const { gap } = spreadFrom(board, Array.from(ridge.crest));
  const slope = range(board.count).filter(
    (i) =>
      !ridge.passes.has(i) &&
      !ridge.crest.has(i) &&
      !foot.has(i) &&
      !board.onEdge[i] &&
      Math.abs(board.r[i]!) < rowBeside(board, i),
  );
  const hills = slope.filter(
    (i) =>
      gap[i]! >= 2 &&
      gap[i]! <= 5 &&
      Math.abs(board.u[i]!) <= board.radius * 0.5,
  );
  const springs = hills.length > 0 ? hills : slope;
  let best: number[] = [];
  let least = Infinity;
  for (let n = 0; n < SPRING_COURSES && least > 3; n++) {
    const spring = pick(random, springs);
    const wander = noiseField(board, random, 2);
    const way = windingWay(
      board,
      spring,
      (i) => board.onEdge[i]! && hexGap(board, i, spring) >= board.radius * 0.9,
      (to) =>
        ridge.crest.has(to) || inFrontOfForces(board, to)
          ? Infinity
          : 1 +
            Math.max(0, height[to]!) * 0.6 +
            Math.max(0, 1 + wander[to]!) * 6 +
            (Math.abs(board.r[to]!) >= rowBeside(board, to) ? 14 : 0),
    );
    if (!way) continue;
    const line = withoutLoops(board, way);
    const straight = straightRun(board, line);
    if (straight < least) {
      best = line;
      least = straight;
    }
  }
  if (best.length > 0) draft.rivers.push(best);
}

/**
 * The course of a river: from edge to edge, winding from
 * one side to the other on flat ground and keeping low where it is not. The
 * first course without a straight stretch longer than half the board's shorter
 * side; if each of them has one, the course with the shortest. A frozen river
 * runs across the field with small bends and pays for coming near a start row,
 * so that no unit starts on its ice where the ground allows it. It is laid for
 * a shape that has none, and by the valley for its frozen river on a hexagon.
 */
export function findRiver(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  const ridge = rangeOf(draft);
  if (ridge) return springRiver(draft, ridge);
  const frozen = isFrozen(draft.site);
  const nearStart =
    board.sizeClass <= 5 || frozen
      ? startRowOf('player', board.size) - 2
      : Infinity;
  const most = Math.min(board.halfWide, board.halfLong);
  let best: number[] = [];
  let least = Infinity;
  for (let n = 0; n < COURSES && least > most; n++) {
    const line = course(
      draft,
      pick(
        random,
        frozen ? ACROSS_THE_FIELD : [...ACROSS_THE_FIELD, ...SIDE_TO_SIDE],
      ),
      frozen ? between(random, 0.1, 0.25) : between(random, 0.35, 0.55),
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
  const drop = board.halfLong <= 8 ? 1 : 1 + random.nextInt(2);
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
 * not below level 0 nor below the water or bed it joins. A frozen river does
 * not broaden onto a start row.
 */
function cutRiver(
  draft: IBattlefieldDraft,
  line: readonly number[],
  broad: number,
  fall?: number[],
): void {
  const { board, random, site } = draft;
  const ridge = rangeOf(draft);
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
  const frozen = isFrozen(site);
  line.forEach((i, at) => {
    // Grows broader downstream; the added hexes have the level of this one.
    const grown = broad + (at / line.length) * 0.5 + wide[i]! * 0.7;
    // Beside a range it is two hexes wide over its lower half.
    const extra = ridge
      ? board.radius > 8 && at >= line.length / 2
        ? 1
        : 0
      : grown > 1.2
        ? 2
        : grown > 0.6
          ? 1
          : 0;
    board.near[i]!.filter(
      (n) =>
        !cells.has(n) &&
        isNew(n) &&
        !own.has(n) &&
        !(ridge && (ridge.crest.has(n) || inFrontOfForces(board, n))) &&
        !(frozen && isStart(board, n)),
    )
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
  if (wet && board.halfWide > 8)
    for (const i of cells.keys())
      if (board.near[i]!.every((n) => draft.depth[n] !== DRY))
        draft.depth[i] = 2;
}

/** Hexes from end to end of a stretch of river on a great board. */
const GREAT_STRETCH = 26;
/** Hexes from ford to ford along a river of a great board. */
const GREAT_FORDS_APART = 12;

/**
 * How often the breadth of the board goes into the rows a river runs over: 1
 * on every hexagon, 2 for a river that runs the length of a long board. A river
 * of a great board has one for every 26 hexes from end to end. So many
 * side streams it may have, and twice as many fords besides the middle one; on
 * a great board fords lie along all of it.
 */
function stretches(board: IBattlefieldBoard, line: readonly number[]): number {
  const from = line[0]!;
  const to = line.at(-1)!;
  const share = isGreat(board)
    ? hexGap(board, from, to) / GREAT_STRETCH
    : Math.abs(board.r[to]! - board.r[from]!) / (2 * board.halfWide);
  return Math.max(1, Math.round(share));
}

/**
 * Up to three fords in the part of the map where the battle is, and two more
 * for each further stretch of the river; on a great board one for every 12
 * hexes from end to end, as its river winds through more of the battle.
 */
function addFords(draft: IBattlefieldDraft, line: readonly number[]): void {
  const { board, random } = draft;
  const apart = isGreat(board)
    ? GREAT_FORDS_APART
    : Math.max(6, Math.floor(board.halfWide * 0.7));
  const middle = line.reduce(
    (best, i, at) =>
      hexGap(board, i, nearestTo(board, 0, 0)) <
      hexGap(board, line[best]!, nearestTo(board, 0, 0))
        ? at
        : best,
    0,
  );
  const first = middle + random.nextInt(5) - 2;
  const pairs = isGreat(board)
    ? Math.ceil(line.length / apart)
    : stretches(board, line);
  const aside = range(pairs).flatMap((n) => [
    first - (n + 1) * apart,
    first + (n + 1) * apart,
  ]);
  for (const at of [first, ...aside]) {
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

/**
 * A side stream from higher ground down to the river. On a rectangle it winds
 * more and does not spring near an end.
 */
function sideStream(draft: IBattlefieldDraft, river: readonly number[]): void {
  const { board, random } = draft;
  const { gap } = spreadFrom(board, river);
  const isRectangle = board.size.halfWidth !== undefined;
  const springs = range(board.count).filter(
    (i) =>
      gap[i]! >= 5 &&
      !board.onEdge[i] &&
      draft.depth[i] === DRY &&
      !isNearEnd(board, i),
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
      (1 + wander[to]!) * (isRectangle ? 4 * (1 + wander[to]!) : 1.5) +
      (board.onEdge[to] ? 6 : 0) +
      (isStart(board, to) ? 2 : 0) +
      (isNearEnd(board, to) ? 9 : 0),
  );
  if (!line) return;
  const stream = withoutLoops(board, line);
  draft.rivers.push(stream);
  cutRiver(draft, stream, -0.6);
}

/**
 * Cuts the river whose course the shape laid, or one found along low ground,
 * maybe with a side stream (none into a frozen river), and lays fords where
 * there is water. The floor of a course the shape laid falls along the river,
 * except on ground with walls.
 */
export function rivers(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const flatFloor = draft.rivers.length > 0;
  if (!flatFloor) findRiver(draft);
  const main = draft.rivers[0];
  // A range may leave no spring.
  if (!main) return;
  // Between walls on a rectangle it stays narrow, so that banks are left.
  const walled = draft.walls && board.size.halfWidth !== undefined;
  const broad =
    board.halfWide <= 8 || walled ? 0.2 : board.halfWide <= 12 ? 0.6 : 1;
  // A canyon's river lies level: a fall raises the ground beside it hex by hex,
  // which would break the ravines into steps no unit climbs.
  const surface = !flatFloor
    ? undefined
    : draft.walls
      ? main.map(() => 0)
      : fallAlong(draft, main);
  cutRiver(draft, main, broad, surface);
  if (
    board.halfWide > 8 &&
    !draft.walls &&
    site.landform !== 'mountains' &&
    !isFrozen(site)
  )
    for (let n = 0; n < stretches(board, main); n++)
      if (random.next() < 0.65) sideStream(draft, main);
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
