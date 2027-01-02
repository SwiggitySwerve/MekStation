/**
 * The road of a convoy on a generated map, laid with `settlement/roads.ts`, and
 * whether a finished map has it.
 */
import type { MissionSide } from '@/types/scenario/BattleMission';

import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { ISettlementWork } from './settlement/site';

import { boardOf, type IBattlefieldBoard, nearestTo } from './board';
import { rowOfSide, stepsOn } from './crossing';
import { type IBattlefieldDraft, hexesOf, range } from './draft';
import { grade, layRoad, ROAD_LEVEL_PAVED, route } from './settlement/roads';

/** Says whether wheels may take the step from a hex to its neighbour. */
function wheelsTake(
  hexes: readonly IHexTerrain[],
  board: IBattlefieldBoard,
): (from: number, to: number) => boolean {
  const steps = stepsOn(hexes, board.size, 'wheeled');
  return (from, to) => {
    const k = board.beside.subarray(from * 6, from * 6 + 6).indexOf(to);
    return steps[from * 6 + k]! > 0;
  };
}

/**
 * Whether a hexagon has the road of a convoy that starts on `row`: every hex
 * of the row that is on the map is road or bridge, and from there wheels get to
 * the far edge on road and bridge alone.
 */
export function hasConvoyRoad(
  hexes: readonly IHexTerrain[],
  radius: number,
  row: number,
): boolean {
  const board = boardOf(hexagonOf(radius));
  const paved = new Set(
    hexes
      .filter(({ features }) =>
        features.some(
          ({ type }) =>
            type === TerrainType.Road || type === TerrainType.Bridge,
        ),
      )
      .map(({ coordinate }) => board.at(coordinate.q, coordinate.r)),
  );
  const onRow = range(board.count).filter((i) => board.r[i] === row);
  if (!onRow.every((i) => paved.has(i))) return false;
  const taken = wheelsTake(hexes, board);
  const reached = new Set(onRow);
  for (const i of reached)
    for (const next of board.near[i]!)
      if (paved.has(next) && taken(i, next)) reached.add(next);
  const far = -Math.sign(row) * radius;
  return Array.from(reached).some((i) => board.r[i] === far);
}

/** Whether wheels can take every step of the roads laid, both ways. */
export function isDrivable(
  draft: IBattlefieldDraft,
  links: ISettlementWork['links'],
): boolean {
  const taken = wheelsTake(hexesOf(draft), draft.board);
  return links.every(([a, b]) => taken(a, b) && taken(b, a));
}

/**
 * Lays a paved road along the whole row the trucks start on and from its middle
 * to the far edge, with a bridge over every water hex, and grades it. It is the
 * first thing built on the finished ground: a settlement comes after it and
 * joins it, so both share one `work`. Returns what says, on the map as it then
 * is, whether wheels can
 * take every step of the road both ways; false too when no way to the far edge
 * was found.
 */
export function layConvoyRoad(
  work: ISettlementWork,
  attacker: MissionSide,
): () => boolean {
  const { draft } = work;
  const { board } = draft;
  const row = rowOfSide(board.rows, attacker);
  const onRow = (i: number) => board.r[i] === row;
  const along = range(board.count)
    .filter(onRow)
    .toSorted((a, b) => board.q[a]! - board.q[b]!);
  const middle = nearestTo(board, 0, board.v[along[0]!]!, onRow);
  layRoad(work, along, ROAD_LEVEL_PAVED);
  const far = -Math.sign(row) * board.radius;
  const way = route(work, middle, (i) => (board.r[i] === far ? 0 : Infinity));
  layRoad(work, way, ROAD_LEVEL_PAVED);
  grade(work);
  const own = [...work.links];

  return () => way.length > 0 && isDrivable(draft, own);
}
