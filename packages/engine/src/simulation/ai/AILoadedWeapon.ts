import {
  hasAmmoForAttack,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { atmLoad } from '@/utils/gameplay/clusterWeapons/atmRounds';
import { loadedWeapon } from '@/utils/gameplay/mmlRounds';

import type { IAIUnitState, IWeapon } from './types';

import { MML_LRM_MODE_ID, selectAmmoMode } from './AIWeaponModeSelector';

/**
 * The weapon with the ammunition the computer fires it with at `distance`: a
 * multi-missile launcher past five hexes has the reach, brackets and damage of
 * its long-range missiles while it has any (MegaMek 48fcb2f64a1b Princess
 * FireControl.java:3812-3852). An ATM has the reach of the round in its next bin. Any other weapon is returned as it is.
 */
export function weaponAsFiredAt(
  attacker: Pick<IAIUnitState, 'ammoState'>,
  weapon: IWeapon,
  distance: number,
): IWeapon {
  const { firingModes } = weapon;
  const atm = atmLoad(weapon, attacker.ammoState);
  if (atm)
    // A weapon already loaded keeps the damage worked out for its target.
    return weapon.longRange === atm.longRange
      ? weapon
      : { ...weapon, ...atm, extremeRange: undefined };
  if (firingModes?.kind !== 'ammo-mode') return weapon;
  const mode = selectAmmoMode(firingModes.modes, {
    distance,
    hasRounds: (candidate) =>
      hasAmmoForAttack(
        attacker.ammoState,
        weapon,
        selectedAmmoWeaponType(weapon, candidate),
      ),
  });
  if (mode.id !== MML_LRM_MODE_ID) return weapon;
  const loaded = loadedWeapon(weapon, MML_LRM_MODE_ID, attacker.ammoState);
  // A weapon already loaded keeps the damage worked out for its target.
  return loaded.longRange === weapon.longRange
    ? weapon
    : { ...loaded, ammoWeaponType: weapon.ammoWeaponType, firingModes };
}

/** The longest reach among the weapons that still work; 0 without any. */
export function longestWeaponRange(
  attacker: Pick<IAIUnitState, 'ammoState' | 'weapons'>,
): number {
  let maxRange = 0;
  for (const weapon of attacker.weapons) {
    if (weapon.destroyed) continue;
    const range = maximumWeaponRange(attacker, weapon);
    if (range > maxRange) maxRange = range;
  }
  return maxRange;
}

/** How far the weapon reaches with the ammunition it has. */
export function maximumWeaponRange(
  attacker: Pick<IAIUnitState, 'ammoState'>,
  weapon: IWeapon,
): number {
  const { extremeRange, longRange } = weaponAsFiredAt(
    attacker,
    weapon,
    Infinity,
  );
  return extremeRange ?? longRange;
}
