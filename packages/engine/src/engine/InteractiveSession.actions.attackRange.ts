import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';

import { RangeBracket } from '@/types/gameplay/HexGridInterfaces';
import {
  bestRangeBracket,
  getWeaponRangeBracket,
  weaponRangeProfile,
} from '@/utils/gameplay/range';

export function bestAttackRangeBracket(
  range: number,
  weaponAttacks: readonly IWeaponAttack[],
): RangeBracket {
  if (weaponAttacks.length === 0) return RangeBracket.Short;

  return bestRangeBracket(
    weaponAttacks.map((weapon) =>
      getWeaponRangeBracket(range, weaponRangeProfile(weapon)),
    ),
  );
}
