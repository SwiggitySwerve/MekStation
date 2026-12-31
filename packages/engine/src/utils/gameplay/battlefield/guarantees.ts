/** Why a finished map cannot be fought on. */
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import {
  type GroundMove,
  GROUND_MOVES,
  type Guarantee,
  type IGuaranteeFault,
} from '@/types/battlefield/Battlefield';
import { importedBoardError } from '@/utils/gameplay/importedBoard';

import { asImportedBoard } from './asBoard';
import { boardOf } from './board';
import { crossingGround, separateRoutes, type StartRows } from './crossing';
import { parts } from './draft';

/**
 * Start hexes each side needs and ways across that share no hex. From the
 * council; the two numbers of a small map are judgement and untested.
 */
const NEEDED = {
  small: {
    startHexes: 4,
    routes: { walk: 1, tracked: 1, wheeled: 1, hover: 1 },
  },
  usual: {
    startHexes: 12,
    routes: { walk: 2, tracked: 1, wheeled: 1, hover: 1 },
  },
};
/** The radius from which the usual numbers hold. */
const USUAL_FROM = 8;

const WHO: Record<GroundMove, string> = {
  walk: 'Walkers',
  tracked: 'Tracks',
  wheeled: 'Wheels',
  hover: 'Hovercraft',
};
const ROUTE_GUARANTEE: Record<GroundMove, Guarantee> = {
  walk: 'walker_routes',
  tracked: 'tracked_route',
  wheeled: 'wheeled_route',
  hover: 'hover_route',
};

/** Whether the hexes of some building do not all touch each other. */
function splitsABuilding(
  hexes: readonly IHexTerrain[],
  radius: number,
): boolean {
  const board = boardOf(radius);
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
 * that may be played. `water` and `ridge` are asked of a draft, not here.
 */
export function guaranteeFaults(
  hexes: readonly IHexTerrain[],
  radius: number,
  rows?: StartRows,
): readonly IGuaranteeFault[] {
  const faults: IGuaranteeFault[] = [];
  const fault = (guarantee: Guarantee, text: string) =>
    faults.push({ guarantee, text });
  const needed = radius < USUAL_FROM ? NEEDED.small : NEEDED.usual;
  const { board, moves } = crossingGround(hexes, radius, rows);

  if (splitsABuilding(hexes, radius))
    fault('buildings', 'A building is split.');

  for (const side of ['north', 'south'] as const)
    for (const move of GROUND_MOVES) {
      const room = moves[move].room[side];
      if (room < needed.startHexes)
        fault(
          'start_room',
          `The ${side} side has ${room} of ${needed.startHexes} start hexes for ${WHO[move].toLowerCase()}.`,
        );
    }

  for (const move of GROUND_MOVES) {
    const { steps, starts } = moves[move];
    const most = needed.routes[move];
    const ways = separateRoutes(board, steps, starts.north, starts.south, most);
    if (ways < most)
      fault(
        ROUTE_GUARANTEE[move],
        most === 1
          ? `${WHO[move]} have no way across.`
          : `${WHO[move]} have ${ways} of ${most} separate ways across.`,
      );
  }

  const format = importedBoardError(
    asImportedBoard(hexes, radius, 'Battlefield'),
  );
  if (format) fault('board_format', format);
  return faults;
}
