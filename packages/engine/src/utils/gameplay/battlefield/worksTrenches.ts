/** Where infantry digs in: short pieces along the line of works, flat and narrow. */
import type { SeededRandom } from '@/simulation/core/SeededRandom';

import { hexGap } from './board';
import { isWet } from './draft';
import { type IFront, type ILine, mayBuild } from './worksLine';

/** Hexes of one piece at most. */
const LONGEST = 5;
/** Hexes in a row a trench may leave out to go on beyond a lane. */
const CROSSED = 2;

/**
 * The line with two to `reach` hexes to dig more at each end, level with its end or
 * bent back from the enemy. It goes on over a bunker or a narrow lane or road, and ends
 * at a step of more than one level, at water and at ground nothing is built on.
 */
function longer(
  front: IFront,
  { way }: ILine,
  reach: number,
  random: SeededRandom,
): readonly number[] {
  const { draft, out, kept } = front;
  const { board, level } = draft;
  const on = [...way];
  for (const side of [-1, 1]) {
    // One hex beyond a gap would stand alone, so two are wanted at least.
    let left = 2 + random.nextInt(reach - 1);
    let crossed = 0;
    while (left > 0 && crossed <= CROSSED) {
      const end = side < 0 ? on[0]! : on.at(-1)!;
      const step = (n: number) => Math.abs(level[n]! - level[end]!);
      const [next] = board.near[end]!.filter(
        (n) =>
          (board.u[n]! - board.u[end]!) * side > 0 &&
          out(n) >= 1 &&
          out(n) <= out(end) &&
          step(n) <= 1 &&
          (mayBuild(front, n) || (kept.has(n) && !isWet(draft, n))),
      ).toSorted((a, b) => step(a) - step(b) || out(b) - out(a));
      if (next === undefined) break;
      if (side < 0) on.unshift(next);
      else on.push(next);
      if (mayBuild(front, next)) {
        left--;
        crossed = 0;
      } else crossed++;
    }
  }
  return on;
}

/**
 * The hexes of the line that are dug out for infantry: all between and beside
 * its `works`, which are its ramparts and bunkers, and some beyond its ends. The
 * gaps stay open, a piece longer than five hexes is broken by one left as it is,
 * and a single hex away from everything is dug only where there is nothing else.
 */
export function placeTrenches(
  front: IFront,
  line: ILine,
  works: ReadonlySet<number>,
  reach: number,
  random: SeededRandom,
): readonly number[] {
  const { board } = front.draft;
  const pieces: number[][] = [[]];
  for (const i of longer(front, line, reach, random))
    if (mayBuild(front, i) && !works.has(i) && !line.gaps.includes(i))
      pieces.at(-1)!.push(i);
    else pieces.push([]);
  const short = pieces.flatMap((piece) => {
    const parts: number[][] = [];
    let rest = piece;
    while (rest.length > LONGEST) {
      // Two hexes at least stay on both sides of the break.
      const at = 2 + random.nextInt(Math.min(LONGEST - 1, rest.length - 4));
      parts.push(rest.slice(0, at));
      rest = rest.slice(at + 1);
    }
    return [...parts, rest];
  });
  const beside = (i: number) =>
    Array.from(works).some((j) => hexGap(board, i, j) === 1);
  const joined = short.filter(
    (piece) => piece.length > 1 || piece.some(beside),
  );
  return (joined.length > 0 ? joined : short).flat();
}
