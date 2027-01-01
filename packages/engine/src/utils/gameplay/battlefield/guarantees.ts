/** Why a finished map cannot be fought on. */
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import {
  type GroundMove,
  GROUND_MOVES,
  type Guarantee,
  type IGuaranteeFault,
} from '@/types/battlefield/Battlefield';
import { type IBoardSize } from '@/utils/gameplay/boardShape';
import { generatedBoardError } from '@/utils/gameplay/importedBoard';

import { waysApart } from './apart';
import { asImportedBoard } from './asBoard';
import { boardOf } from './board';
import { crossingGround, routesAcross, type StartRows } from './crossing';
import { parts } from './draft';

/**
 * A side needs this many start hexes, or two thirds (rounded down) of the hexes
 * on its start row and the two behind it where that is fewer.
 */
const START_HEXES = 12;
const startHexesNeeded = (area: number): number =>
  Math.min(START_HEXES, Math.floor((area * 2) / 3));

/**
 * Ways across that share no hex. From the council; the number for walkers on a
 * small map is judgement and untested.
 */
const ROUTES = {
  small: { walk: 1, tracked: 1, wheeled: 1, hover: 1 },
  usual: { walk: 2, tracked: 1, wheeled: 1, hover: 1 },
};
/** Half the width from which the usual numbers hold. */
const USUAL_FROM = 8;

const WHO: Record<GroundMove, string> = {
  walk: 'Walkers',
  tracked: 'Tracks',
  wheeled: 'Wheels',
  hover: 'Hovercraft',
};
/** A side as the player knows it: the player starts in the south. */
export const SIDE = { north: "The enemy's side", south: 'Your side' } as const;
const ROUTE_GUARANTEE: Record<GroundMove, Guarantee> = {
  walk: 'walker_routes',
  tracked: 'tracked_route',
  wheeled: 'wheeled_route',
  hover: 'hover_route',
};

/** Whether the hexes of some building do not all touch each other. */
function splitsABuilding(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
): boolean {
  const board = boardOf(size);
  const buildings = new Map<string, Set<number>>();
  for (const { coordinate, features } of hexes)
    for (const { buildingId } of features) {
      if (buildingId === undefined) continue;
      const held = buildings.get(buildingId) ?? new Set();
      buildings.set(buildingId, held.add(board.at(coordinate.q, coordinate.r)));
    }
  return Array.from(buildings.values()).some(
    (held) => parts(board, (i) => held.has(i)).length > 1,
  );
}

/**
 * The guarantees these hexes break, in the order of GUARANTEES; none of a map
 * that may be played. `water`, `ridge` and `settlement` are asked of a draft, not
 * here.
 */
export function guaranteeFaults(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
  rows?: StartRows,
): readonly IGuaranteeFault[] {
  const faults: IGuaranteeFault[] = [];
  const fault = (guarantee: Guarantee, text: string) =>
    faults.push({ guarantee, text });
  const ground = crossingGround(hexes, size, rows);
  const { board, moves, startArea } = ground;
  const routes = board.halfWide < USUAL_FROM ? ROUTES.small : ROUTES.usual;

  if (splitsABuilding(hexes, size)) fault('buildings', 'A building is split.');

  for (const side of ['north', 'south'] as const)
    for (const move of GROUND_MOVES) {
      const room = moves[move].room[side];
      const needed = startHexesNeeded(startArea[side]);
      if (room < needed)
        fault(
          'start_room',
          `${SIDE[side]} has ${room} of ${needed} start hexes for ${WHO[move].toLowerCase()}.`,
        );
    }

  for (const move of GROUND_MOVES) {
    const most = routes[move];
    const ways = routesAcross(board, moves[move], most);
    if (ways < most)
      fault(
        ROUTE_GUARANTEE[move],
        most === 1
          ? `${WHO[move]} have no way across.`
          : `${WHO[move]} have ${ways} of ${most} separate ways across.`,
      );
  }

  // Two ways that share no hex can still run through one gap side by side, and
  // on a long board that gap decides the battle.
  if (size.halfWidth !== undefined && !waysApart(ground))
    fault('walker_routes', 'Walkers have no two ways that stay apart.');

  const format = generatedBoardError(
    asImportedBoard(hexes, size, 'Battlefield'),
  );
  if (format) fault('board_format', format);
  return faults;
}
