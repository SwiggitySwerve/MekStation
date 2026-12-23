import type { IAmmoSlotState } from '@/types/gameplay';

import { roundsPerShot } from '../clusterWeapons/missileRack';
import { drawsFromBin, isInfernoBin } from './state';

interface IAmmunitionWeapon {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  readonly ammoWeaponType?: string;
}

/**
 * The damage one round adds when its bin explodes: the damage of the whole
 * salvo (AmmoMounted.java:89-131, 48fcb2f64), read from a weapon of the unit
 * that fires it. ATM and MML ammunition of one rack size differ by missile.
 */
export function explosionDamagePerRound(
  bin: Pick<IAmmoSlotState, 'weaponType' | 'weaponId'>,
  weapons: readonly IAmmunitionWeapon[],
): number | undefined {
  const missiles = /(?:^|-)(atm|mml)-?(\d+)-(er|he|lrm|srm)\b/.exec(
    bin.weaponType,
  );
  if (missiles) {
    const perMissile = { er: 1, he: 3, lrm: 1, srm: 2 }[missiles[3]] ?? 1;
    return Number(missiles[2]) * perMissile;
  }
  // A missile explodes for its usual 2 points (AmmoMounted.java:89-131).
  if (isInfernoBin(bin)) return 2;
  const weapon = weapons.find((candidate) => drawsFromBin(candidate, bin));
  if (!weapon || !(weapon.damage > 0)) return undefined;
  return weapon.damage / roundsPerShot(weapon.id, weapon.name);
}
