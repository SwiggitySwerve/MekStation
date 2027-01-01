/** Where the bunkers of a line of works stand: by what is seen from them. */
import { hexDistance } from '@/utils/gameplay/hexMath';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { createGridWithTerrain } from '@/utils/gameplay/sessionTerrain';

import { coordOf, hexGap } from './board';
import { hexesOf, range } from './draft';
import { type IFront, type ILine, mayBuild } from './worksLine';

/** Bunkers stand at least this far apart. */
const APART = 3;
/** How far the ground ahead is watched, in hexes. */
const REACH = 9;
/** A bunker whose front another one sees is worth this much more. */
const COVERED = 1.3;
/** So is one in the line, and one within two hexes of a way through it or a rampart. */
const IN_LINE = 1.15;
const BESIDE = 1.1;

/**
 * Up to `wanted` hexes on the line, at its ends or directly behind it, taken one after the
 * other. Each sees the most ground ahead, where ground one bunker already sees
 * counts half and ground two see nothing; lanes, fords and the ground before the
 * ramparts count double. Places behind a rampart are left to 'Mechs. `close` is
 * asked once for a hex about to be taken, and may refuse it. The draft has its
 * ramparts already.
 */
export function placeBunkers(
  front: IFront,
  { way, gaps }: ILine,
  ramparts: readonly number[],
  wanted: number,
  close: (i: number) => boolean,
): readonly number[] {
  const { draft, out, ahead, behind } = front;
  const { board, level } = draft;
  const grid = createGridWithTerrain(board.size, hexesOf(draft));
  const line = new Set(way);
  const dear = new Set([
    ...draft.lanes.flat(),
    ...draft.fords,
    ...ramparts.flatMap((i) => [...ahead(i, 1), ...ahead(i, 2)]),
  ]);
  // Nothing closes the way behind a gap, stands in the place of a 'Mech or, off
  // the line, in its field of fire.
  const free = new Set([
    ...[...gaps, ...ramparts].flatMap(behind),
    ...ramparts.flatMap((i) => ahead(i, 1)).filter((i) => !line.has(i)),
  ]);
  const taken = new Set([...gaps, ...ramparts]);
  const near = new Set([
    ...way,
    ...way.flatMap(behind),
    // The line may go on by a hex at each end, though not to the front.
    ...[way[0]!, way.at(-1)!].flatMap((i) =>
      board.near[i]!.filter((n) => out(n) <= out(i)),
    ),
  ]);
  const watched = range(board.count).filter(
    // Every third hex says as much as all.
    (j) => (board.q[j]! - board.r[j]! + 3 * board.count) % 3 === 0,
  );
  const places = Array.from(near)
    .filter((i) => mayBuild(front, i) && !taken.has(i) && !free.has(i))
    .map((i) => {
      const from = coordOf(board, i);
      // Troops and vehicles in a bunker see from its floor.
      const sees = (j: number) =>
        calculateLOS(from, coordOf(board, j), grid, level[i]!).hasLOS;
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
          (Array.from(taken).some((j) => hexGap(board, j, i) <= 2)
            ? BESIDE
            : 1),
      };
    });

  const chosen: (typeof places)[number][] = [];
  const refused = new Set<number>();
  const times = new Uint8Array(board.count);
  while (chosen.length < wanted) {
    let best: (typeof places)[number] | undefined;
    let most = 0;
    for (const place of places) {
      if (refused.has(place.i)) continue;
      if (chosen.some(({ i }) => hexGap(board, i, place.i) < APART)) continue;
      const ground = place.seen.reduce(
        (sum, j) =>
          sum + (dear.has(j) ? 2 : 1) * Math.max(0, 1 - times[j]! / 2),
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
    if (!close(best.i)) {
      refused.add(best.i);
      continue;
    }
    chosen.push(best);
    for (const j of best.seen) times[j]!++;
  }
  return chosen.map(({ i }) => i);
}
