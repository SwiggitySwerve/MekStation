/**
 * Field works on a finished map: ramparts for 'Mechs, bunkers for troops and
 * trenches for infantry on the line its holder defends. Only the hexes of these
 * change.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IWorksRequest } from '@/types/battlefield/Battlefield';
import type { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { bunkerAt } from '@/types/gameplay/Bunker';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { type ILaidWorks, range } from './draft';
import { pocketsOf } from './settlement/pockets';
import { type ISettlementWork, strip } from './settlement/site';
import { placeBunkers } from './worksBunkers';
import { findLine, frontOf, type ILine, mayBuild } from './worksLine';
import { canRaise, placeRamparts, viewsOf } from './worksRamparts';
import { placeTrenches } from './worksTrenches';

/** `worksRefusal` lets only hexagons through. */
type HexagonRadius = (typeof SUPPORTED_MAP_RADII)[number];

/**
 * How many hexes of the line are held and ways through it left open, the fewest
 * and the most ramparts on it, its bunkers, and how many hexes the trenches may
 * run on at each end.
 */
const AMOUNTS: Record<
  HexagonRadius,
  {
    readonly held: number;
    readonly gaps: number;
    readonly ramparts: readonly [number, number];
    readonly bunkers: number;
    readonly beyond: number;
  }
> = {
  5: { held: 4, gaps: 1, ramparts: [1, 1], bunkers: 1, beyond: 2 },
  8: { held: 7, gaps: 2, ramparts: [1, 2], bunkers: 2, beyond: 2 },
  12: { held: 11, gaps: 2, ramparts: [2, 3], bunkers: 3, beyond: 3 },
  17: { held: 15, gaps: 2, ramparts: [3, 4], bunkers: 4, beyond: 4 },
};

/**
 * Lines drawn at most; the one with the most ramparts is taken. The first takes
 * the best ground there is, each after it leans more to ground a bank fits on.
 */
const LINES = 8;
const WISH = 1;

/**
 * Lays the works in front of the holder's start row and returns their hexes, or
 * nothing where no line, no rampart or too few bunkers fit; the draft is then of
 * no more use. Where the ground shelters 'Mechs by itself there are fewer
 * ramparts, but never none. Trees and ground cover go from the hexes of the
 * works only. The roof of a bunker is level with a rampart beside it. In a
 * settlement the works stay off its streets and lots, and no bunker shuts in a
 * vehicle between the houses.
 */
export function layWorks(
  work: ISettlementWork,
  { holder }: IWorksRequest,
  random: SeededRandom,
): ILaidWorks | undefined {
  const { draft } = work;
  const { board, level, site } = draft;
  const amounts = AMOUNTS[board.radius as HexagonRadius];
  const front = frontOf(work, holder);
  const [fewest, most] = amounts.ramparts;
  const wanted = random.next() < 0.5 ? fewest : most;
  const raisable = new Set(
    range(board.count).filter(
      (i) => mayBuild(front, i) && canRaise(front, [i]),
    ),
  );
  const viewFrom = viewsOf(front);
  let best: { line: ILine; pieces: readonly (readonly number[])[] } | undefined;
  for (let k = 0; k < LINES && (best?.pieces.length ?? 0) < wanted; k++) {
    const line = findLine(front, random, amounts, (i) =>
      raisable.has(i) ? k * WISH : 0,
    );
    if (!line) continue;
    const pieces = placeRamparts(front, line, wanted, viewFrom);
    if (pieces.length > (best?.pieces.length ?? 0)) best = { line, pieces };
  }
  if (!best) return undefined;
  const { line, pieces } = best;
  const ramparts = pieces.flat();
  for (const i of ramparts) {
    strip(work, i);
    draft.built.delete(i);
    level[i]!++;
  }
  const pockets = site.settlement === 'none' ? undefined : pocketsOf(work);
  const bunkers = placeBunkers(
    front,
    line,
    ramparts,
    amounts.bunkers,
    (i) => pockets?.close([i], 'building') ?? true,
  );
  if (bunkers.length < amounts.bunkers) return undefined;
  for (const i of bunkers) {
    strip(work, i);
    draft.built.set(i, [bunkerAt(board.q[i]!, board.r[i]!)]);
  }
  return { ramparts, bunkers, ...line };
}

/**
 * Digs the trenches of a map that has its other works, if it has room for any.
 * Like all that is built they take the place of trees and ground cover. Nothing
 * else moves, and no height does.
 */
export function digTrenches(
  work: ISettlementWork,
  works: ILaidWorks,
  { holder }: IWorksRequest,
  random: SeededRandom,
): void {
  const { draft } = work;
  const trenches = placeTrenches(
    frontOf(work, holder),
    works,
    new Set([...works.ramparts, ...works.bunkers]),
    AMOUNTS[draft.board.radius as HexagonRadius].beyond,
    random,
  );
  for (const i of trenches)
    draft.built.set(i, [{ type: TerrainType.Trench, level: 1 }]);
}
