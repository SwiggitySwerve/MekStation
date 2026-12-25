import type { IUnitGameState } from '@/types/gameplay';

import { isAutocannon } from './autocannonModes';

/**
 * Whether a critical on this gun of a vehicle or aircraft only damages it: the
 * first on an autocannon, under the Core house rule (MegaMek 48fcb2f64
 * CoreRulesWeapons.setACHit).
 */
export function autocannonHolds(
  unit: Partial<Pick<IUnitGameState, 'coreAutocannonHits' | 'componentDamage'>>,
  gun: { readonly id: string; readonly name: string },
): boolean {
  return (
    unit.coreAutocannonHits === true &&
    isAutocannon(gun.id, gun.name) &&
    !unit.componentDamage?.playtestAutocannonFirstCrits?.includes(gun.id)
  );
}

/** What the log calls such a hit; the state counts it for the next one. */
export const GUN_DAMAGED = 'weapon_damaged';
