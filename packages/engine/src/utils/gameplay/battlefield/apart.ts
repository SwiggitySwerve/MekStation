/** Whether two ways across stay apart, or squeeze through the same gap. */
import { hexGap } from './board';
import { type ICrossingGround } from './crossing';

/** Hexes from one way to the other. */
const APART = 3;
/** Rows from a start row in which the ways may be closer than that. */
const NEAR_START = 4;

/**
 * The way across from north to south that keeps to one side of the board as
 * far as it goes, between the start rows. Undefined when there is none. It can
 * be walked back as well: a walker starts only in hexes it could step into, and
 * nothing else bars a walker one way only.
 *
 * At each hex it tries the neighbours in turn from the one it came from, first
 * those on its own side (the directions of AXIAL_DIRECTION_DELTAS run
 * clockwise). A hex that led nowhere is not tried again.
 */
function wayAlong(
  { board, rows, moves }: ICrossingGround,
  side: 'west' | 'east',
): number[] | undefined {
  const { steps, starts } = moves.walk;
  const goals = new Set(starts.south);
  const tried = new Uint8Array(board.count);
  const round = side === 'west' ? 5 : 1;
  // A row's hexes stand from west to east.
  const from = side === 'west' ? starts.north : [...starts.north].reverse();
  for (const start of from) {
    if (tried[start]) continue;
    tried[start] = 1;
    // Each hex with the direction back, and how many neighbours it has tried.
    const way = [{ at: start, back: side === 'west' ? 1 : 0, turns: 0 }];
    for (let last = way.at(-1); last; last = way.at(-1)) {
      if (goals.has(last.at)) return way.map(({ at }) => at);
      if (last.turns === 6) {
        way.pop();
        continue;
      }
      last.turns++;
      const k = (last.back + round * last.turns) % 6;
      const next = board.beside[last.at * 6 + k]!;
      const back = (k + 3) % 6;
      if (
        next < 0 ||
        tried[next] ||
        board.r[next]! < rows.north ||
        board.r[next]! > rows.south ||
        !steps[last.at * 6 + k]
      )
        continue;
      tried[next] = 1;
      way.push({ at: next, back, turns: 0 });
    }
  }
  return undefined;
}

/**
 * Whether walkers have two ways across that stay at least 3 hexes apart, but
 * for the 4 rows next to each start row. Looks only at the way farthest west
 * and the one farthest east: two other ways lie between these, so they come
 * together wherever these do.
 */
export function waysApart(ground: ICrossingGround): boolean {
  const { board, rows } = ground;
  const inTheField = (i: number) =>
    board.r[i]! - rows.north > NEAR_START &&
    rows.south - board.r[i]! > NEAR_START;
  const west = wayAlong(ground, 'west')?.filter(inTheField);
  const east = wayAlong(ground, 'east')?.filter(inTheField);
  return (
    west !== undefined &&
    east !== undefined &&
    west.every((a) => east.every((b) => hexGap(board, a, b) >= APART))
  );
}
