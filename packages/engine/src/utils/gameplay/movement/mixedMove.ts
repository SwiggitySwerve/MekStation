/**
 * One walk that goes forwards and backwards. The declared move keeps its
 * `path`; `backwardHexes` lists the path indexes entered backwards. It is set
 * only on a mixed move: a move that is all forwards or all backwards is
 * recorded as before (`backwardMove.ts`). Turns are priced to the facing each
 * step needs, so a step backwards faces the unit away from where it goes.
 */
import type { IHexCoordinate } from '@/types/gameplay';

import { hexDistance, hexEquals } from '../hexMath';

/** How a declared path was walked, in the form the move records it. */
export type IMoveGears =
  | { readonly kind: 'forward' | 'backward' }
  | { readonly kind: 'mixed'; readonly backwardHexes: readonly number[] }
  | { readonly kind: 'invalid' };

/**
 * Sort the claimed backward entries of `path`. An index outside 1 to the last
 * hex, or one listed twice, is invalid. All entries backwards is a plain
 * backward move, unless the path ends where it began.
 */
export function moveGears(
  path: readonly IHexCoordinate[],
  backwardHexes: readonly number[],
): IMoveGears {
  const sorted = [...backwardHexes].sort((a, b) => a - b);
  const valid = sorted.every(
    (index, i) =>
      Number.isInteger(index) &&
      index >= 1 &&
      index < path.length &&
      index !== sorted[i - 1],
  );
  if (!valid) return { kind: 'invalid' };
  if (sorted.length === 0) return { kind: 'forward' };
  const start = path[0];
  const end = path[path.length - 1];
  return sorted.length === path.length - 1 &&
    start &&
    end &&
    !hexEquals(start, end)
    ? { kind: 'backward' }
    : { kind: 'mixed', backwardHexes: sorted };
}

/**
 * The hexes that count for the target's movement modifier: all of them, or in
 * a mixed move those entered since the last change between forwards and
 * backwards (MegaMek 48fcb2f64 MoveStep.java:576-580). Turns do not reset it.
 */
export function hexesMovedSinceGearChange(
  path: readonly IHexCoordinate[],
  backwardHexes?: readonly number[],
): number {
  const backwards = new Set(backwardHexes);
  let hexes = 0;
  let gear = false;
  path.forEach((hex, index) => {
    const previous = path[index - 1];
    if (!previous) return;
    const next = backwards.has(index);
    if (next !== gear) hexes = 0;
    gear = next;
    hexes += hexDistance(previous, hex);
  });
  return hexes;
}
