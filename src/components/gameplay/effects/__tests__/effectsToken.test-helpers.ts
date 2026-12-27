import type { IHexCoordinate, IMechToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

/** A north-facing, visible 'Mech token named after its id. */
export function makeToken(
  unitId: string,
  position: IHexCoordinate,
  side: GameSide = GameSide.Player,
): IMechToken {
  return {
    unitId,
    name: unitId,
    side,
    position,
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId.toUpperCase(),
    unitType: TokenUnitType.Mech,
  };
}
