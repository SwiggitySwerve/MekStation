/**
 * How far a gun an aircraft was built with reaches in the air: the last of
 * MegaMek's four air brackets it fires in (48fcb2f64 WeaponType.java:834,
 * `maxRange`). `flightRanges.ts` owns how wide the brackets are.
 */
import type { AirReach, IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { weaponAttackValueBracket } from '@/utils/construction/equipmentBV/weaponAttackValues';

import { artilleryWeapon } from '../artillery/artilleryWeapons';
import { builtAttackValues } from './airDamage';

/**
 * Nearly every weapon reaches as far as it has an attack value. These have
 * another `maxRange` in their own class.
 */
const OWN_REACH: Readonly<Record<string, AirReach>> = {
  // CLProtoMekAC8.java, ISMagshotGaussRifle.java, ISLB10XACPrototype.java,
  // CLStreakSRM2OS.java name none, so they keep the short one.
  protomechac8: 'short',
  magshotgr: 'short',
  'islbxac10prototype-registry': 'short',
  'streaksrm2-os': 'short',
  // CLProtoMekAC4.java, ISRifleLight.java and the two larger, SniperCannon.java,
  // ThumperCannon.java, CLFussilade.java.
  protomechac4: 'medium',
  'rifle-cannon-light': 'medium',
  'rifle-cannon-medium': 'medium',
  'rifle-cannon-heavy': 'medium',
  'sniper-cannon': 'medium',
  'thumper-cannon': 'medium',
  'fusillade-registry': 'medium',
  // ISGAC2.java and the three larger have an extreme value and reach long.
  'gac-2': 'long',
  'gac-4': 'long',
  'gac-6': 'long',
  'gac-8': 'long',
  // ISTHBLB2XAC.java, ISTHBLB5XAC.java, ISTHBLB20XAC.java name none, so their
  // values count in the short bracket only.
  'lb-2-x-ac-thb': 'short',
  'lb-5-x-ac-thb': 'short',
  'lb-20-x-ac-thb': 'short',
  // These have a bracket and no attack value: ISTSEMPCannon.java and its two
  // variants, ISCenturionWeaponSystem.java.
  'tsemp-cannon': 'medium',
  'tsemp-one-shot-registry': 'medium',
  'tsemp-repeating-cannon-registry': 'medium',
  'centurion-weapon-system-registry': 'medium',
  // ISAC2Primitive.java.
  'autocannon-2p-registry': 'long',
};

/**
 * The gun of an aircraft with its reach and attack values in the air. Artillery
 * keeps its own ranges in map sheets. A multi-missile launcher holds short-range
 * missiles until it is loaded with others (WeaponType.java:1119-1127).
 */
export function withAirReach(weapon: IWeapon): IWeapon {
  const shell = artilleryWeapon(weapon.id, weapon.name);
  if (shell && shell.kind !== 'cannon') return weapon;
  const ids = [weapon.mountId, weapon.ammoWeaponType].filter(
    (id) => id !== undefined,
  );
  const airReach =
    ids.map((id) => OWN_REACH[id]).find(Boolean) ??
    ids.map(weaponAttackValueBracket).find(Boolean) ??
    'short';
  const values = ids
    .map((id) => builtAttackValues(id, weapon))
    .find(({ attackValues }) => attackValues);
  return { ...weapon, airReach, ...values };
}
