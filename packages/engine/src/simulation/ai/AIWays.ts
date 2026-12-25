/**
 * What the walls and the ice on its way cost the computer player, and the ways
 * round them. MegaMek's bot weighs longer ways too
 * (LongestPathFinder.java:160-260).
 */
import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IAIUnitState, IMove } from './types';

import { type IIceCost, withoutThinIce } from './AIIce';
import { wallCost, withoutBuildings } from './AIWalls';

type Avoided = Pick<IMove, 'avoidsBuildings' | 'avoidsIce'>;

/** The board a move is planned on: what it goes round is closed. */
export function boardAsPlanned(
  grid: IHexGrid,
  from: IHexCoordinate,
  { avoidsBuildings, avoidsIce }: Avoided,
): IHexGrid {
  const open = avoidsBuildings ? withoutBuildings(grid, from) : grid;
  return avoidsIce ? withoutThinIce(open, from) : open;
}

const placeOf = ({ destination, facing }: IMove): string =>
  `${coordToKey(destination)}/${facing}`;

/**
 * The moves, each with what its way costs the unit. One that has to pay goes
 * round instead where its MP reach the same hex and facing at a lower cost.
 * `movesOn` finds the moves on a board.
 */
export function priceWays(
  moves: readonly IMove[],
  unit: IAIUnitState,
  grid: IHexGrid,
  movesOn: (grid: IHexGrid) => readonly IMove[] = () => [],
  iceCost?: (move: IMove) => IIceCost,
): readonly IMove[] {
  let walls = false;
  let ice = false;
  const priced = (move: IMove): IMove => {
    const wall = wallCost(move, unit, grid);
    const { cost = 0, onIce = false } = iceCost?.(move) ?? {};
    walls ||= wall > 0;
    ice ||= onIce && cost > 0;
    return wall + cost === 0 ? move : { ...move, wayCost: wall + cost };
  };
  let best = moves.map(priced);
  const avoidable: readonly (Avoided | false)[] = [
    walls && { avoidsBuildings: true },
    ice && { avoidsIce: true },
    walls && ice && { avoidsBuildings: true, avoidsIce: true },
  ];
  for (const avoided of avoidable) {
    if (!avoided) continue;
    const round = new Map(
      movesOn(boardAsPlanned(grid, unit.position, avoided)).map((move) => [
        placeOf(move),
        move,
      ]),
    );
    best = best.map((move) => {
      const { wayCost = 0 } = move;
      const other = wayCost > 0 && round.get(placeOf(move));
      if (!other) return move;
      const way = priced({ ...other, ...avoided });
      return (way.wayCost ?? 0) < wayCost ? way : move;
    });
  }
  return best;
}
