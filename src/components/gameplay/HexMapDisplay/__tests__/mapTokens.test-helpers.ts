import type { IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

/** A north-facing, unselected player Mech; override what a case is about. */
export function makeMapToken(overrides: Partial<IUnitToken> = {}): IUnitToken {
  return {
    unitId: 'unit',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

/** The same Mech under the short identity the camera-fit suites use. */
export function makeFitToken(overrides: Partial<IUnitToken>): IUnitToken {
  return makeMapToken({ unitId: 'u', designation: 'U', ...overrides });
}
