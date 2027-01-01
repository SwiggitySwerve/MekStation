/**
 * Field works on a finished map: a trench line with gaps, its bank and its
 * bunkers. Only the dug hexes change.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type {
  BattlefieldRadius,
  IWorksRequest,
} from '@/types/battlefield/Battlefield';

import { bunkerAt } from '@/utils/terrain/bunker';

import type { IBattlefieldDraft, ILaidWorks } from './draft';

import { placeBunkers } from './worksBunkers';
import { findLine, frontOf, type IFront, isWet, mayDig } from './worksLine';

/** Hexes dug along the line, ways left open and bunkers. */
const AMOUNTS: Record<
  BattlefieldRadius,
  { readonly dug: number; readonly gaps: number; readonly bunkers: number }
> = {
  5: { dug: 4, gaps: 1, bunkers: 1 },
  8: { dug: 7, gaps: 2, bunkers: 2 },
  12: { dug: 11, gaps: 2, bunkers: 3 },
  17: { dug: 15, gaps: 2, bunkers: 4 },
};

/**
 * Raises the dug hexes to a bank: one level above the ground behind, by a level
 * at most, and only where every step beside it is then one level or none. On a
 * crest, and beside water or a dry bed, nothing is raised.
 */
function raiseBank({ draft, behind }: IFront, dug: readonly number[]): void {
  const { board, level } = draft;
  const on = new Set(dug);
  const raised = new Set(
    dug.filter(
      (i) =>
        behind(i).some((j) => !on.has(j) && level[j] === level[i]) &&
        !board.near[i]!.some((n) => isWet(draft, n)),
    ),
  );
  const top = (i: number) => level[i]! + (raised.has(i) ? 1 : 0);
  // One hex left as it is may be a step too far below the next.
  for (let steep = true; steep; ) {
    steep = false;
    for (const i of raised)
      if (board.near[i]!.some((n) => Math.abs(top(i) - top(n)) > 1)) {
        raised.delete(i);
        steep = true;
      }
  }
  for (const i of raised) level[i]!++;
}

/**
 * Lays the works in front of the holder's start row and returns their hexes, or
 * nothing where no line fits; the draft is then of no more use. Trees and ground
 * cover go from the dug hexes only. A bunker stands on the ground as it was, so
 * its roof is level with the bank beside it.
 */
export function layWorks(
  draft: IBattlefieldDraft,
  { holder }: IWorksRequest,
  random: SeededRandom,
): ILaidWorks | undefined {
  const { board, level } = draft;
  const amounts = AMOUNTS[board.radius as BattlefieldRadius];
  const front = frontOf(draft, holder);
  const line = findLine(front, random, amounts);
  if (!line) return undefined;
  const { gaps } = line;
  const strip = (i: number) => {
    draft.woods[i] = 0;
    draft.ground[i] = undefined;
    draft.groundLevel[i] = 1;
  };
  const dug = line.way.filter((i) => mayDig(front, i) && !gaps.includes(i));
  dug.forEach(strip);

  // Bunkers are placed by what they see with the bank there, and it is then
  // raised again without them.
  const ground = level.slice();
  raiseBank(front, dug);
  const bunkers = placeBunkers(front, line, amounts.bunkers, (i) => ground[i]!);
  if (bunkers.length < amounts.bunkers) return undefined;
  const trench = dug.filter((i) => !bunkers.includes(i));
  level.set(ground);
  raiseBank(front, trench);
  for (const i of bunkers) {
    strip(i);
    draft.built.set(i, [bunkerAt(board.q[i]!, board.r[i]!)]);
  }
  return { trench, bunkers, gaps };
}
