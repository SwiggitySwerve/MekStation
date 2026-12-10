import type { IGameUnit, IHexCoordinate } from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';

export const PLAYER_DEPLOY_ROW = 5;
export const OPPONENT_DEPLOY_ROW = -5;

/** A unit's deploy hex and facing at GameCreated. */
export interface IDeployPlacement {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
}

/**
 * Returns one deploy placement per unit, in the order given: Player units
 * on row PLAYER_DEPLOY_ROW (+5) facing North, every other side on row
 * OPPONENT_DEPLOY_ROW (-5) facing South, and q = the unit's index among
 * the units of its own side so far, minus 2. Pure: reads only each
 * unit's side and its position in the list. The engine's GameCreated
 * reducer, the replay hex-map projection and the fog view model (for a
 * contact never observed) all place units with it.
 */
export function deployPlacementsFor(
  units: readonly Pick<IGameUnit, 'side'>[],
): readonly IDeployPlacement[] {
  let playerIndex = 0;
  let opponentIndex = 0;
  return units.map((unit) => {
    const isPlayer = unit.side === GameSide.Player;
    const col = isPlayer ? playerIndex++ : opponentIndex++;
    return {
      position: {
        q: col - 2,
        r: isPlayer ? PLAYER_DEPLOY_ROW : OPPONENT_DEPLOY_ROW,
      },
      facing: isPlayer ? Facing.North : Facing.South,
    };
  });
}
