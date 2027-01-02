/** Where a settlement may lie. */
import { hexGap } from '../board';
import { parts, range } from '../draft';
import { isRiver } from '../water';
import { type ISettlementWork, Use, around, isWater } from './site';

/** Whether a hex lies between the start rows, at least `off` rows from both. */
export const isBetween = (
  { draft: { board } }: ISettlementWork,
  i: number,
  off = 1,
): boolean =>
  board.r[i]! >= board.rows.north + off &&
  board.r[i]! <= board.rows.south - off;

/** Ground looked at around a possible middle, in hexes. */
const LOOK = 4;

/**
 * The `count` best places for the middle of a settlement, best first: dry and
 * even ground around, near the middle row, at most a third of the radius from
 * the middle of the board and never on a ridge. An old road close by counts
 * for a place, water only with `byWater`. One draw for each hex looked at.
 */
export function chooseCentres(
  work: ISettlementWork,
  count: number,
  byWater: boolean,
): number[] {
  const { draft, random, use } = work;
  const { board, level } = draft;
  const middle = board.at(0, 0);
  const look = Math.min(work.reach, LOOK);
  const scored = range(board.count)
    .filter(
      (i) =>
        hexGap(board, i, middle) * 3 <= board.radius &&
        isBetween(work, i, 3) &&
        !isWater(work, i) &&
        !draft.ridge?.crest.has(i),
    )
    .map((i) => {
      const ground = around(work, i, look);
      const dry = ground.filter((j) => !isWater(work, j));
      const rough = dry.reduce(
        (sum, j) => sum + Math.min(2, Math.abs(level[j]! - level[i]!)),
        0,
      );
      const road = around(work, i, 2).some((j) => use[j] !== Use.Free);
      const score =
        (12 * dry.length - 7 * rough) / ground.length -
        Math.abs(board.r[i]!) * 1.5 +
        (byWater && dry.length < ground.length ? 5 : 0) +
        (road ? 5 : 0) +
        random.next() * 4;
      return { i, score };
    });
  return scored
    .toSorted((x, y) => y.score - x.score || x.i - y.i)
    .slice(0, count)
    .map(({ i }) => i);
}

/** What a plan gains for the houses on the lesser of two banks. */
const BOTH_BANKS = 1.5;

/** The gain of a plan across a river for having lots on a second bank. */
export function secondBank(
  work: ISettlementWork,
  lots: ReadonlySet<number>,
): number {
  const banks = parts(work.draft.board, (i) => !isWater(work, i))
    .map((bank) => bank.filter((i) => lots.has(i)).length)
    .toSorted((x, y) => y - x);
  return BOTH_BANKS * (banks[1] ?? 0);
}

/** How a place is planned: its shapes, and one drawn plan of a shape. */
interface IPlanning<Shape, Plan> {
  /** The shapes to try, the one the ground asks for first. */
  readonly shapes: (centre: number) => readonly Shape[];
  readonly plan: (shape: Shape, centre: number) => Plan | undefined;
  /** Plans drawn for each shape. */
  readonly plans: number;
  /** The score from which no other shape is tried. */
  readonly enough: number;
}

/** The best plan of the first shape that scores enough, else the best of all. */
export function choosePlan<Shape, Plan extends { readonly score: number }>(
  work: ISettlementWork,
  { shapes, plan, plans, enough }: IPlanning<Shape, Plan>,
): Plan | undefined {
  const centres = chooseCentres(work, 8, isRiver(work.draft.site));
  if (centres.length === 0) return undefined;
  let kept: Plan | undefined;
  for (const shape of shapes(centres[0]!)) {
    let best: Plan | undefined;
    for (let n = 0; n < plans; n++) {
      const drawn = plan(shape, centres[n % centres.length]!);
      if (drawn && drawn.score > (best?.score ?? 0)) best = drawn;
    }
    if (best && best.score >= enough) return best;
    if (best && best.score > (kept?.score ?? 0)) kept = best;
  }
  return kept;
}
