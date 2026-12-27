import type { GameSide, IUnitToken } from '@/types/gameplay';

import { TokenUnitType } from '@/types/gameplay';

/** A standing Mech token at the board centre; `extra` overrides any field. */
export function token(
  unitId: string,
  side: GameSide,
  extra: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side,
    position: { q: 0, r: 0 },
    facing: 0,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId,
    unitType: TokenUnitType.Mech,
    ...extra,
  } as IUnitToken;
}
