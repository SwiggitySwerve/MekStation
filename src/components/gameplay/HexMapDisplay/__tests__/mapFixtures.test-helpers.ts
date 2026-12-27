import type { IUnitToken, IWeaponStatus } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

/** A southeast-facing, unselected player Mech. */
export function makeToken(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'unit',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

/** A right-arm medium laser reaching 2 / 4 / 6 hexes. */
export function makeWeapon(
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    location: 'right_arm',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 2, medium: 4, long: 6 },
    ...overrides,
  };
}
