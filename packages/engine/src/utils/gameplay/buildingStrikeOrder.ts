/** How an order against a building names a melee attack (buildingStrike.ts). */
import type { IGameState, IHexAttackDeclaredPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

export const STRIKE_PREFIX = 'strike:';

/** A melee attack in place of a weapon in an order against a building. */
export function isStrikeId(id: string): boolean {
  return id.startsWith(STRIKE_PREFIX);
}

/** Whether the unit's melee of this turn is an ordered building strike. */
export function strikesBuildingThisTurn(
  state: Pick<IGameState, 'turnEvents' | 'turn'>,
  unitId: string,
): boolean {
  return state.turnEvents.some(
    (event) =>
      event.type === GameEventType.HexAttackDeclared &&
      event.turn === state.turn &&
      event.actorId === unitId &&
      (event.payload as IHexAttackDeclaredPayload).weaponAttacks.some(
        ({ weaponId }) => isStrikeId(weaponId),
      ),
  );
}
