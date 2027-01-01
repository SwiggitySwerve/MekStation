/**
 * Ways between the start rows for wheels, which the rules stop at more ground
 * than anything else on land. `crossing.ts` says which steps wheels may take.
 */
import {
  type IBattlefieldBoard,
  cheapestWay,
  isGreat,
  spreadFrom,
} from './board';
import { clearGround } from './cover';
import { type StepCosts, stepsOn } from './crossing';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  isStart,
  parts,
  range,
} from './draft';
import { bankOf, smooth } from './slopes';
import { ford, isLake, isSea } from './water';

const wheelSteps = (draft: IBattlefieldDraft): StepCosts =>
  stepsOn(hexesOf(draft), draft.board.size, 'wheeled');

/** Whether a lane may start or end on a hex: dry or a ford, and no crest. */
const mayEnd = (draft: IBattlefieldDraft, i: number): boolean =>
  draft.depth[i]! < 1 && !draft.ridge?.crest.has(i);

/**
 * What a lane pays on top for each hex of a lake or sea it would have to ford:
 * it is to be gone round, or crossed where it is narrowest, where a river has
 * to be crossed somewhere.
 */
const STILL_WATER = 40;

/**
 * What a lane pays on top to cut through a wall of a canyon: it is to take a
 * ravine, so that the walls stay.
 */
const CANYON_WALL = 60;

/**
 * The price of a step for a lane: the movement points where wheels may take it,
 * else a high price that grows with the climb and the depth to be removed, and
 * far higher into a lake. Infinity into the crest of a ridge. Hexes on the edge
 * or far out on a flank cost more.
 */
export function openingPrice(draft: IBattlefieldDraft, steps: StepCosts) {
  const { board, level, depth, site } = draft;
  const still = isLake(site) || isSea(site);
  // A way far out on a flank is of no use to a slow force, which stands on the
  // middle half of its row; on a great wide map that is more than 9 hexes.
  const flank = Math.max(
    Math.min(9, board.halfWide * 0.7),
    isGreat(board) ? board.halfWide / 2 : 0,
  );
  return (from: number, to: number): number => {
    if (draft.ridge?.crest.has(to)) return Infinity;
    const aside =
      (board.onEdge[to] ? 4 : 0) +
      Math.max(0, Math.abs(board.u[to]!) - flank) * 2;
    const k = board.beside.subarray(from * 6, from * 6 + 6).indexOf(to);
    const step = steps[from * 6 + k]!;
    if (step) return step + aside;
    const rise = Math.abs(level[from]! - level[to]!);
    return (
      6 +
      aside +
      Math.max(0, rise - 1) * 5 +
      Math.max(0, depth[to]!) * 4 +
      (depth[to] !== DRY && rise > 1 ? 40 : 0) +
      (depth[to] !== DRY && still ? STILL_WATER : 0) +
      (rise > 1 && draft.walls ? CANYON_WALL : 0)
    );
  };
}

/**
 * Makes the hexes of a lane passable: water becomes a ford, trees
 * and ground that stops wheels go, and dry hexes that stand more than a level
 * above the lane are lowered, though not below the water beside them.
 */
function clearLane(draft: IBattlefieldDraft, lane: readonly number[]): void {
  const { depth, level } = draft;
  for (const i of lane) {
    if (depth[i]! > 0) ford(draft, [i]);
    draft.woods[i] = 0;
    clearGround(draft, i);
  }
  const lower = (i: number, beside: number) => {
    const most = Math.max(level[beside]! + 1, bankOf(draft, i));
    if (level[i]! > most && depth[i] === DRY) level[i] = most;
  };
  for (let at = 1; at < lane.length; at++) lower(lane[at]!, lane[at - 1]!);
  for (let at = lane.length - 2; at >= 0; at--) lower(lane[at]!, lane[at + 1]!);
}

/**
 * Opens two lanes on boards up to 17 hexes wide and on islands, and three on
 * the others, from the north start row to the south one. A lane takes the
 * ground that needs the fewest changes, so it finds the passes and fords by
 * itself, and keeps away from the lanes it laid before where it can. Lanes a
 * shape already listed in the draft are cleared with these.
 */
export function openLanes(draft: IBattlefieldDraft): void {
  const { board } = draft;
  // A third causeway would leave little of a strait between islands.
  const wanted =
    board.halfWide <= 8 || draft.site.landform === 'islands' ? 2 : 3;
  const opening = openingPrice(draft, wheelSteps(draft));
  const crowd = new Float64Array(board.count);
  const rowOf = (side: 1 | -1) =>
    range(board.count).filter(
      (i) => isStart(board, i, side) && mayEnd(draft, i),
    );
  const south = new Set(rowOf(1));
  for (let n = 0; n < wanted; n++) {
    const lane = cheapestWay(
      board,
      rowOf(-1),
      (i) => south.has(i),
      (from, to) =>
        opening(from, to) +
        crowd[to]! +
        (draft.fords.has(to) || draft.ridge?.passes.has(to) ? 0 : 0.2),
    );
    if (!lane) break;
    draft.lanes.push(lane);
    const { gap } = spreadFrom(board, lane);
    const keep = Math.min(8, board.halfWide * 0.5 + 1);
    for (let i = 0; i < board.count; i++)
      crowd[i]! += Math.max(0, keep - gap[i]!) * 1.5;
  }
  for (const lane of draft.lanes) clearLane(draft, lane);
  smooth(draft);
}

/** The largest ground on which every step can also be taken back. */
export function mainGround(
  board: IBattlefieldBoard,
  steps: StepCosts,
): ReadonlySet<number> {
  const seen = new Uint8Array(board.count);
  let best: number[] = [];
  for (let i = 0; i < board.count; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const part = [i];
    for (const at of part)
      for (let k = 0; k < 6; k++) {
        const n = board.beside[at * 6 + k]!;
        // The step back is the neighbour's in the opposite direction.
        if (n < 0 || seen[n] || !steps[at * 6 + k]) continue;
        if (!steps[n * 6 + ((k + 3) % 6)]) continue;
        seen[n] = 1;
        part.push(n);
      }
    if (part.length > best.length) best = part;
  }
  return new Set(best);
}

/** The share of a start row that is left as it is when shut off. */
const JOINED = 0.55;

/**
 * Where more than the rest of a start row is cut off from the main ground of
 * wheels, clears lanes from its largest shut part to that ground until enough of
 * the row is joined. A lane may free a single hex, since each may be closed by
 * itself (light woods); a row that may stay shut by 45% never needs as many
 * lanes as there are rows from the middle to an end.
 */
export function joinRows(draft: IBattlefieldDraft): void {
  const { board } = draft;
  for (const side of [1, -1] as const)
    for (let n = 0; n < board.halfLong; n++) {
      const steps = wheelSteps(draft);
      const main = mainGround(board, steps);
      const row = range(board.count).filter(
        (i) => isStart(board, i, side) && draft.depth[i]! < 1,
      );
      const shut = new Set(row.filter((i) => !main.has(i)));
      if (shut.size <= row.length * (1 - JOINED)) break;
      const largest = parts(board, (i) => shut.has(i)).toSorted(
        (x, y) => y.length - x.length,
      )[0]!;
      const link = cheapestWay(
        board,
        largest.filter((i) => mayEnd(draft, i)),
        (i) => main.has(i) && mayEnd(draft, i),
        openingPrice(draft, steps),
      );
      if (!link) break;
      clearLane(draft, link);
      smooth(draft);
    }
}
