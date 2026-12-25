import type { IGameState } from '@/types/gameplay/GameSessionStateTypes';

import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { hasReinforcementsComing } from './gameState/reinforcementState';
import { getUnitOperability } from './unitOperability';

/** Every side a battle can have, in seat order. */
export const ALL_GAME_SIDES: readonly GameSide[] = Object.values(GameSide);

type HasSide = { readonly side?: GameSide };

/**
 * The sides of a battle, in seat order. The units say which: once one belongs
 * to a third side or later, only the sides that field a unit count. Any other
 * battle is player against opponent, also while one of them has no unit.
 */
export function battleSides(
  units: Readonly<Record<string, HasSide>> | readonly HasSide[],
): readonly GameSide[] {
  const present = new Set(Object.values(units).map(({ side }) => side));
  const sides = ALL_GAME_SIDES.filter((side) => present.has(side));
  return isFreeForAll(sides) ? sides : [GameSide.Player, GameSide.Opponent];
}

/** Whether a third side or later is among these: everyone against everyone. */
export function isFreeForAll(sides: readonly GameSide[]): boolean {
  return sides.some(
    (side) => side !== GameSide.Player && side !== GameSide.Opponent,
  );
}

/**
 * The sides that still have a unit in the fight, in seat order. A unit that
 * withdrew or ejected does not count, though it is not `destroyed`; one still
 * on its way does.
 */
export function sidesStanding(
  state: Pick<IGameState, 'units' | 'reinforcements'>,
): readonly GameSide[] {
  const standing = new Set(
    Object.values(state.units)
      .filter((unit) => getUnitOperability(unit).onField)
      .map(({ side }) => side),
  );
  return battleSides(state.units).filter(
    (side) => standing.has(side) || hasReinforcementsComing(state, side),
  );
}

/** The last side with a unit in the fight, a draw when none is left, else null. */
export function lastSideStanding(
  state: Pick<IGameState, 'units' | 'reinforcements'>,
): GameSide | 'draw' | null {
  const [side, ...others] = sidesStanding(state);
  return others.length > 0 ? null : (side ?? 'draw');
}
