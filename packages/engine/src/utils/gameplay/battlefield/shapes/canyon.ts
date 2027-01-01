/** The shape of a canyon. */
import { noiseField, spreadFrom } from '../board';
import { type IBattlefieldDraft, clamp, pick } from '../draft';
import { gorge } from './gorge';
import { cutRavines, type RavineHex } from './ravines';
import { ACROSS_THE_FIELD, SIDE_TO_SIDE, course } from './shapeTools';

/** A step limit no board reaches, so that nothing is smoothed. */
const NO_LIMIT = 99;

/** Heights of the canyon before the ravines: what a ravine is cut into. */
interface IWalls {
  /** Steps from the course. */
  readonly gap: Int16Array;
  /** 1 for a wall or the plateau, 0 for the floor. */
  readonly wall: Uint8Array;
  /** Height of the plateau where its noise is level, and of a ledge. */
  readonly rim: number;
  readonly ledge: number;
}

/**
 * How often a canyon is drawn anew for a bank without room for its ravines.
 * On the smallest board 3 in 1,000 first draws are.
 */
const DRAWS = 20;

/**
 * Lays out the course of the main river or dry bed, then a floor along it at
 * height 0 on the course and 1 beside it, walls up to a plateau of 4 to 7
 * levels, here and there a ledge half way up, and on each bank ravines. Draws
 * again until each bank has two. A rectangle has its own (`gorge.ts`).
 */
export function canyon(draft: IBattlefieldDraft): void {
  draft.walls = true;
  if (draft.board.size.halfWidth !== undefined) return gorge(draft);
  for (let n = 1; !draw(draft) && n < DRAWS; n++);
}

/** One canyon; whether each bank got at least two ravines. */
function draw(draft: IBattlefieldDraft): boolean {
  const { board, random, site, height, limit } = draft;
  const R = board.radius;
  const line = course(
    draft,
    pick(random, random.next() < 0.65 ? SIDE_TO_SIDE : ACROSS_THE_FIELD),
    R <= 5 ? 0.12 : 0.3,
  );
  draft.rivers.length = 0;
  draft.rivers.push(line);
  const { gap, owner } = spreadFrom(board, line);
  const width = noiseField(board, random, 4);
  const ledges = noiseField(board, random, 4);
  const plateau = noiseField(board, random, 5);
  // Lower walls on the smallest board, so that a ravine of three hexes leads out;
  // never so low that the plateau is less than three levels above the floor.
  const rim = R <= 5 ? 3 : (R <= 8 ? 3 : 4) + Math.floor(site.relief * 2);
  const ledge = Math.floor(rim / 2) + 1;
  // Half the width of the floor, narrower on the smallest board.
  const half = R <= 5 ? 0.6 : R <= 8 ? 1 : R <= 12 ? 1.6 : 2.1;
  const wall = new Uint8Array(board.count);
  for (let i = 0; i < board.count; i++) {
    const out = gap[i]! - Math.max(1, half + width[i]! * 1.4);
    height[i] =
      out <= 0
        ? gap[i] === 0
          ? 0
          : 1
        : ledges[i]! > 0.1 && out <= 2
          ? ledge
          : 1 + rim + clamp(plateau[i]!, R <= 5 ? 0 : -0.6, 1) * 1.2;
    wall[i] = out > 0 ? 1 : 0;
    limit[i] = NO_LIMIT;
  }
  const walls: IWalls = { gap, wall, rim: rim + 1, ledge };
  // On boards of radius 8 and below 2 ravines in each bank, 3 up to 12 and 5
  // above.
  const fewest = cutRavines(
    draft,
    { courses: [line], along: (i) => owner[i]! / line.length, wall },
    {
      wanted: R <= 8 ? 2 : R <= 12 ? 3 : 5,
      spacing: R <= 5 ? 3 : R <= 8 ? 5 : R <= 12 ? 6 : 7,
      lay: (mouth, may) => ravine(draft, walls, mouth, may),
    },
  );
  return fewest >= 2;
}

/**
 * The ravine from a mouth: a way up one level for each hex. A ledge beside it
 * would join it to the next ravine, so there is none.
 */
function ravine(
  draft: IBattlefieldDraft,
  walls: IWalls,
  mouth: number,
  may: (i: number) => boolean,
): readonly RavineHex[] | undefined {
  const { board, height } = draft;
  const way = climb(draft, walls, mouth, may);
  if (!way) return undefined;
  for (const i of way)
    for (const n of board.near[i]!)
      if (!way.includes(n) && height[n] === walls.ledge) height[n] = walls.rim;
  return way.map((i, step) => [i, Math.min(step + 1, walls.rim + 1)]);
}

/**
 * The shortest way of wall hexes from `mouth` on which a unit can climb one
 * level for each hex, from level 1 (the floor beside it is 1, or 0 where the
 * river or bed lies) until a hex of the plateau beside it is no
 * more than a level higher. Of equal ways the one that leads farther from the
 * course. Nothing when the board has no room for it.
 */
function climb(
  { board, height }: IBattlefieldDraft,
  { gap, wall, ledge }: IWalls,
  mouth: number,
  may: (i: number) => boolean,
): number[] | undefined {
  const from = new Map([[mouth, -1]]);
  const heightAt = new Map([[mouth, 1]]);
  const queue = [mouth];
  for (const at of queue) {
    const level = heightAt.get(at)!;
    const way = [at];
    for (let i = from.get(at)!; i >= 0; i = from.get(i)!) way.unshift(i);
    const arrived = board.near[at]!.some(
      (n) =>
        wall[n] &&
        may(n) &&
        !way.includes(n) &&
        height[n]! > ledge &&
        Math.round(height[n]!) <= level + 1,
    );
    if (arrived) return way;
    for (const n of board.near[at]!.toSorted((x, y) => gap[y]! - gap[x]!))
      if (wall[n] && may(n) && !from.has(n)) {
        from.set(n, at);
        heightAt.set(n, level + 1);
        queue.push(n);
      }
  }
  return undefined;
}
