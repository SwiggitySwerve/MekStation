/** The road of a convoy on a generated map, laid with `settlement/roads.ts`. */
import type { MissionSide } from '@/types/scenario/BattleMission';

import { nearestTo } from './board';
import { stepsOn } from './crossing';
import { type IBattlefieldDraft, hexesOf, range } from './draft';
import { grade, layRoad, ROAD_LEVEL_PAVED, route } from './settlement/roads';
import { type ISettlementWork, Use } from './settlement/site';

/**
 * Lays a paved road along the whole row the trucks start on and from its middle
 * to the far edge, with a bridge over every water hex, and grades it. It is the
 * first thing built on the finished ground: other roads and buildings come
 * after it. Returns what says, on the map as it then is, whether wheels can
 * take every step of the road both ways; false too when no way to the far edge
 * was found.
 */
export function layConvoyRoad(
  draft: IBattlefieldDraft,
  attacker: MissionSide,
): () => boolean {
  const { board } = draft;
  const row = board.rows[attacker === 'player' ? 'south' : 'north'];
  const onRow = (i: number) => board.r[i] === row;
  const along = range(board.count)
    .filter(onRow)
    .toSorted((a, b) => board.q[a]! - board.q[b]!);
  const middle = nearestTo(board, 0, board.v[along[0]!]!, onRow);
  const work: ISettlementWork = {
    draft,
    random: draft.random,
    use: new Uint8Array(board.count).fill(Use.Free),
    links: [],
    centre: middle,
    reach: 0,
  };
  layRoad(work, along, ROAD_LEVEL_PAVED);
  const far = -Math.sign(row) * board.radius;
  const way = route(work, middle, (i) => (board.r[i] === far ? 0 : Infinity));
  layRoad(work, way, ROAD_LEVEL_PAVED);
  grade(work);

  return () => {
    if (way.length === 0) return false;
    const steps = stepsOn(hexesOf(draft), board.radius, 'wheeled');
    const taken = (from: number, to: number) => {
      const k = board.beside.subarray(from * 6, from * 6 + 6).indexOf(to);
      return steps[from * 6 + k]! > 0;
    };
    return work.links.every(([a, b]) => taken(a, b) && taken(b, a));
  };
}
