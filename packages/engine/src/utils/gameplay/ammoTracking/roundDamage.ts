import type { IAmmoSlotState } from '@/types/gameplay';

import { getNativeAmmoBVGroup } from '@/utils/construction/battleValueAmmo';
import { itemAt } from '@/utils/indexed';

import { roundsPerShot } from '../clusterWeapons/missileRack';
import { isTandemChargeBin } from '../tandemCharge';
import { drawsFromBin, isCoolantPodBin, looseMissiles } from './state';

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
  bin: Pick<IAmmoSlotState, 'munition' | 'weaponType' | 'weaponId'>,
  weapons: readonly IAmmunitionWeapon[],
): number | undefined {
  const missiles = /(?:^|-)(atm|mml)-?(\d+)-(er|he|lrm|srm)\b/.exec(
    bin.weaponType,
  );
  if (missiles) {
    const perMissile =
      { er: 1, he: 3, lrm: 1, srm: 2 }[itemAt(missiles, 3)] ?? 1;
    return Number(missiles[2]) * perMissile;
  }
  // A missile explodes for its usual damage, a tandem-charge one for a point
  // more (AmmoMounted.java:89-131).
  const loose = looseMissiles(bin);
  if (loose)
    return (loose === 'SRM' ? 2 : 1) + (isTandemChargeBin(bin) ? 1 : 0);
  // AmmoType.java:15418, AmmoMounted.java:89-131.
  if (isCoolantPodBin(bin)) return 10;
  // A Long Tom shell is 25 points whether or not a gun aboard can fire it
  // (AmmoType.java:4175-4195, AmmoMounted.java:89-131).
  if (getNativeAmmoBVGroup(bin.weaponType) === 'LONG_TOM:25') return 25;
  const weapon = weapons.find((candidate) => drawsFromBin(candidate, bin));
  if (!weapon || !(weapon.damage > 0)) return undefined;
  // Tandem-charge missiles for one size of rack: 3 points each, not 2.
  const damage = weapon.damage * (isTandemChargeBin(bin) ? 1.5 : 1);
  return damage / roundsPerShot(weapon.id, weapon.name);
}
