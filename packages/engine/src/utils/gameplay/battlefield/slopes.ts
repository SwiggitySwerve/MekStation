/** Turns the heights of a map into whole levels, and measures its steps. */
import { type IBattlefieldDraft, DRY, isWet, parts, range } from './draft';

/**
 * Rounds the height to levels, lowers what is steeper than its limit, then
 * raises each dry hex beside water or a dry bed to at least its level. That
 * raise comes last, so such a bank may stand above its limit.
 */
export function settle(draft: IBattlefieldDraft): void {
  const { board, level } = draft;
  for (let i = 0; i < board.count; i++) level[i] = Math.round(draft.height[i]!);
  smooth(draft);
  for (let i = 0; i < board.count; i++) {
    if (isWet(draft, i)) continue;
    for (const n of board.near[i]!)
      if (isWet(draft, n)) level[i] = Math.max(level[i]!, level[n]!);
  }
}

/**
 * Lowers dry hexes until each is at most its limit above every neighbour, but
 * never below the water beside it.
 */
export function smooth(draft: IBattlefieldDraft): void {
  const { board, level, limit } = draft;
  const waiting = range(board.count);
  for (const i of waiting)
    for (const n of board.near[i]!) {
      if (level[n]! <= level[i]! + limit[n]!) continue;
      const most = Math.max(level[i]! + limit[n]!, bankOf(draft, n));
      // Water keeps its own level.
      if (level[n]! > most && draft.depth[n] === DRY && !draft.bed[n]) {
        level[n] = most;
        waiting.push(n);
      }
    }
}

/**
 * The level of the highest water or dry bed beside a hex: the lowest a bank may
 * be. -Infinity away from both.
 */
export function bankOf(draft: IBattlefieldDraft, i: number): number {
  let most = -Infinity;
  for (const n of draft.board.near[i]!)
    if (draft.depth[n] !== DRY || draft.bed[n])
      most = Math.max(most, draft.level[n]!);
  return most;
}

/** A rock has fewer hexes than this. */
const ROCK_HEXES = 4;

/**
 * Lowers each rock, a few hexes with steps of `least` levels or more on every
 * side, to the lowest ground beside it, the highest rocks first, but no hex
 * below the water beside it.
 */
export function clearRocks(draft: IBattlefieldDraft, least: number): void {
  const { board, level } = draft;
  for (let low = Math.max(...level); low > 0; low--)
    for (const rock of parts(board, (i) => level[i]! >= low)) {
      if (rock.length >= ROCK_HEXES) continue;
      const beside = rock.flatMap((i) =>
        board.near[i]!.filter((n) => level[n]! < low).map((n) => ({
          foot: level[n]!,
          step: level[i]! - level[n]!,
        })),
      );
      if (beside.some(({ step }) => step < least)) continue;
      const foot = Math.min(...beside.map((side) => side.foot));
      for (const i of rock) level[i] = Math.max(foot, bankOf(draft, i));
    }
}

/** The largest difference in level between a hex and a neighbour. */
export const steepest = (draft: IBattlefieldDraft, i: number): number => {
  let most = 0;
  for (const n of draft.board.near[i]!)
    most = Math.max(most, Math.abs(draft.level[i]! - draft.level[n]!));
  return most;
};
