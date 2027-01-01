/** Where the bunkers of a trench line stand: by what is seen from them. */
import { hexDistance } from '@/utils/gameplay/hexMath';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { coordOf, hexGap } from './board';
import { hexesOf, range } from './draft';
import { type IFront, type ILine, mayDig } from './worksLine';

/** Bunkers stand at least this far apart. */
const APART = 3;
/** How far the ground ahead is watched, in hexes. */
const REACH = 9;
/** A bunker whose front another one sees is worth this much more. */
const COVERED = 1.3;
/** So is one in the line, and one within two hexes of a way through it. */
const IN_LINE = 1.15;
const BY_GAP = 1.1;

/**
 * Up to `wanted` hexes on the line or directly behind it, taken one after the
 * other. Each sees the most ground ahead, where ground one bunker already sees
 * counts half and ground two see nothing; lanes and fords count double. The
 * draft has its bank already, but `floor` gives the ground a bunker stands on.
 */
export function placeBunkers(
  front: IFront,
  { way, gaps }: ILine,
  wanted: number,
  floor: (i: number) => number,
): readonly number[] {
  const { draft, out, ahead, behind } = front;
  const { board } = draft;
  const grid = createGridFromHexTerrain(board.radius, hexesOf(draft));
  const line = new Set(way);
  const lanes = new Set([...draft.lanes.flat(), ...draft.fords]);
  // Nothing closes the way behind a gap.
  const free = new Set(gaps.flatMap(behind));
  const near = new Set([...way, ...way.flatMap(behind)]);
  const watched = range(board.count).filter(
    // Every third hex says as much as all.
    (j) => (board.q[j]! - board.r[j]! + 3 * board.count) % 3 === 0,
  );
  const places = Array.from(near)
    .filter((i) => mayDig(front, i) && !gaps.includes(i) && !free.has(i))
    .map((i) => {
      const from = coordOf(board, i);
      // Troops and vehicles in a bunker see from its floor.
      const sees = (j: number) =>
        calculateLOS(from, coordOf(board, j), grid, floor(i)).hasLOS;
      return {
        i,
        sees,
        seen: watched.filter(
          (j) =>
            out(j) > out(i) &&
            hexDistance(from, coordOf(board, j)) <= REACH &&
            sees(j),
        ),
        worth:
          (line.has(i) ? IN_LINE : 1) *
          (gaps.some((gap) => hexGap(board, gap, i) <= 2) ? BY_GAP : 1),
      };
    });

  const chosen: (typeof places)[number][] = [];
  const times = new Uint8Array(board.count);
  while (chosen.length < wanted) {
    let best: (typeof places)[number] | undefined;
    let most = 0;
    for (const place of places) {
      if (chosen.some(({ i }) => hexGap(board, i, place.i) < APART)) continue;
      const ground = place.seen.reduce(
        (sum, j) =>
          sum + (lanes.has(j) ? 2 : 1) * Math.max(0, 1 - times[j]! / 2),
        0,
      );
      const helped = chosen.some(({ sees }) => ahead(place.i, 1).some(sees));
      const score = ground * place.worth * (helped ? COVERED : 1);
      if (score > most) {
        most = score;
        best = place;
      }
    }
    if (!best) break;
    chosen.push(best);
    for (const j of best.seen) times[j]!++;
  }
  return chosen.map(({ i }) => i);
}
