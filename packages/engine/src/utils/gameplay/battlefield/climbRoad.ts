/** The road up a mountain climb, laid with `settlement/roads.ts`. */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { ROAD_LEVEL_GRAVEL } from '@/utils/gameplay/movement/terrainRules';

import type { ISettlementWork } from './settlement/site';

import { nearestTo, ROW_HEIGHT, withoutLoops } from './board';
import { isDrivable } from './convoyWay';
import { between, range } from './draft';
import { isClimb } from './pairs';
import { grade, layRoad, route } from './settlement/roads';
import { smooth } from './slopes';

/** Whether a site asks for the road up its mountain. */
export const hasClimbRoad = (site: ISiteProfile): boolean =>
  isClimb(site) && site.climbRoad !== 'off';

/** Rows of the way up from one bend of the road to the next. */
const BEND_EVERY = 8;

/**
 * Lays a gravel road from the south edge up to the north edge. It swings from
 * one side to the other about every 8 rows, with no bend on a peak, and rises
 * one level for each hex at most. Returns what says, on the map as it then is,
 * whether wheels can take every step of it both ways.
 */
export function layClimbRoad(work: ISettlementWork): () => boolean {
  const { draft } = work;
  const { board, random } = draft;
  const { rows, halfLong, halfWide } = board;
  const long = rows.south - rows.north;
  const bends = Math.max(2, Math.round(long / BEND_EVERY));
  const swing = Math.min(8, halfWide * 0.6);
  // On a wide board the road may stand aside of the middle.
  const middle = between(random, -0.4, 0.4) * Math.max(0, halfWide - swing - 3);
  const side = random.next() < 0.5 ? 1 : -1;
  // A bend on a peak is often too steep for wheels, which costs a try.
  const open = (i: number) => !board.onEdge[i] && !draft.ridge?.crest.has(i);
  const stops = range(bends).map((k) =>
    nearestTo(
      board,
      middle + (k % 2 ? -side : side) * swing * between(random, 0.6, 1),
      (rows.south - (long * (k + 0.6)) / bends) * ROW_HEIGHT,
      open,
    ),
  );
  const edge = (row: number) => (i: number) =>
    board.r[i] === row ? 0 : Infinity;
  const legs = [
    route(work, stops[0]!, edge(halfLong)).reverse(),
    ...stops
      .slice(1)
      .map((stop, k) =>
        route(work, stops[k]!, (i) => (i === stop ? 0 : Infinity)),
      ),
    route(work, stops.at(-1)!, edge(-halfLong)),
  ];
  const way = withoutLoops(
    board,
    legs.flatMap((leg, k) => (k ? leg.slice(1) : leg)),
  );
  layRoad(work, way, ROAD_LEVEL_GRAVEL);
  // Ground beside a cutting may then stand too high over it, and lowering that
  // can move the road where it bends back beside itself.
  for (let n = 0; n < 3; n++) {
    grade(work);
    smooth(draft);
  }
  return () =>
    legs.every(({ length }) => length > 0) && isDrivable(draft, work.links);
}
