/**
 * Keeps vehicles from being shut in where they start. A 'Mech walks through an
 * orchard or a garden; wheels and hovercraft cannot, and no vehicle goes through
 * a building. So a walker's way out is not enough to ask for.
 */
import type { IBattlefieldBoard } from '../board';

import { type StepCosts, stepsOn } from '../crossing';
import { hexesOf, range } from '../draft';
import { type ISettlementWork, isWater, rowsOff } from './site';

/** What closes a hex: a building to all vehicles, light woods not to tracks. */
type Closing = 'building' | 'trees';
/** Rows off a start row on which vehicles may start. */
const STARTS = 1;
/** Share of the ground a vehicle had that has to stay within its reach. */
const KEPT = 0.5;
/** Hexes of ground below which a vehicle on it is shut in. */
const TRAP = 15;

/** For each hex the ground it hangs together with, both ways; none if closed. */
function groundsOn(
  board: IBattlefieldBoard,
  steps: StepCosts,
  closed: ReadonlySet<number>,
): (readonly number[] | undefined)[] {
  const grounds = new Array<readonly number[] | undefined>(board.count);
  for (const from of range(board.count)) {
    if (grounds[from] || closed.has(from)) continue;
    const ground = [from];
    grounds[from] = ground;
    for (const at of ground)
      for (let k = 0; k < 6; k++) {
        const n = board.beside[at * 6 + k]!;
        if (n < 0 || grounds[n] || closed.has(n)) continue;
        // The step back is the neighbour's in the opposite direction.
        if (!steps[at * 6 + k] || !steps[n * 6 + ((k + 3) % 6)]) continue;
        grounds[n] = ground;
        ground.push(n);
      }
  }
  return grounds;
}

/**
 * Reads the ground as it is now and returns a question for whoever closes hexes
 * from here on: whether these may be closed too. They may not where a vehicle on
 * or beside a start row would be left with less than half the ground it had.
 * Hexes that may are taken as closed in the next question.
 *
 * No building goes beside a start that was shut in before. `waysOut` in
 * `startHexes.ts` moves who would start there, but lets vehicles break through a
 * building, so that one would hide the trap.
 */
export function startsStayOpen(
  work: ISettlementWork,
): (cells: readonly number[], by: Closing) => boolean {
  const { board, woods } = work.draft;
  const hexes = hexesOf(work.draft);
  const starts = range(board.count).filter((i) => rowsOff(work, i) <= STARTS);
  // Nobody is left in water or trees at the start, so such a hex is no trap.
  const open = starts.filter((i) => !isWater(work, i) && woods[i] === 0);
  const vehicles = (['wheeled', 'hover', 'tracked'] as const).map((move) => {
    const steps = stepsOn(hexes, board.radius, move);
    const had = groundsOn(board, steps, new Set());
    const traps = new Set(
      open.flatMap((i) => (had[i]!.length < TRAP ? had[i]! : [])),
    );
    return { move, steps, had, traps, closed: new Set<number>() };
  });
  return (cells, by) => {
    const met = vehicles.filter(
      ({ move }) => by === 'building' || move !== 'tracked',
    );
    const beside = cells.flatMap((i) => board.near[i]!);
    const fits = met.every(({ steps, had, traps, closed }) => {
      if (by === 'building' && beside.some((i) => traps.has(i))) return false;
      const shut = new Set([...closed, ...cells]);
      const left = groundsOn(board, steps, shut);
      return starts.every(
        (i) => shut.has(i) || left[i]!.length >= had[i]!.length * KEPT,
      );
    });
    if (fits)
      for (const { closed } of met) for (const i of cells) closed.add(i);
    return fits;
  };
}
