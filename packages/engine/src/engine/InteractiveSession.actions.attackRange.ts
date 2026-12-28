import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type { RangeBracket } from '@/types/gameplay/HexGridInterfaces';

import {
  bestRangeBracket,
  getWeaponRangeBracket,
  weaponRangeProfile,
} from '@/utils/gameplay/range';

export function bestAttackRangeBracket(
  range: number,
  weaponAttacks: readonly IWeaponAttack[],
): RangeBracket {
  return bestRangeBracket(
    weaponAttacks.map((weapon) =>
      getWeaponRangeBracket(range, weaponRangeProfile(weapon)),
    ),
  );
}
