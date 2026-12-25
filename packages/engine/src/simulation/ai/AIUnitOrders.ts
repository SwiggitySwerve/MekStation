/** When the computer has a unit spend its turn on clearing a jam. */
import type { IUnitGameState } from '@/types/gameplay';

import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { clearableRotaryJams } from '@/utils/gameplay/autocannonJam';
import { averageAutocannonDamage } from '@/utils/gameplay/damage/expectedDamage';

import type { IWeapon } from './types';

/**
 * Whether the unit gives up running, jumping and its attacks to clear its
 * jammed Rotary autocannons: when they would do more than every weapon it can
 * still fire. Under the Core house rule it keeps its attacks, so it always does.
 */
export function shouldClearRotaryJams(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
): boolean {
  if (unit.clearingJams) return false;
  if (unit.prone || unit.isRetreating || unit.isWithdrawing) return false;
  const jammed = new Set(
    clearableRotaryJams(unit).map(({ weaponId }) => weaponId),
  );
  if (jammed.size === 0) return false;
  if (unit.coreJamClearing) return true;
  const usable = weapons.filter(
    (weapon) =>
      !jammed.has(weapon.id) && getLiveWeaponLegality(weapon, unit).legal,
  );
  const lost = weapons
    .filter(({ id }) => jammed.has(id))
    .reduce((sum, gun) => sum + averageAutocannonDamage(gun, 'Burst6'), 0);
  return lost > usable.reduce((sum, { damage }) => sum + damage, 0);
}
