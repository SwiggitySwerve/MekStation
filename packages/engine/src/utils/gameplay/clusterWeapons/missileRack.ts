/**
 * Missile rack identification shared by the firing side (runner cluster/Streak
 * resolution, selected-AMS session cluster) and the damage previews, so a
 * mount reads as the same rack everywhere.
 *
 * The family check mirrors `isMissileWeapon` in `specialWeaponMechanics`; it is
 * kept local because that module imports this one's facade.
 */

import { TORPEDO_FAMILY } from '../underwaterAttacks';
import { weaponTypeText } from '../weaponTypeText';

const ROCKETS = String.raw`(?<![a-z])rl|rocket[\s-]*launcher`;
const MISSILE_FAMILY = new RegExp(
  String.raw`lrm|srm|mml|mrm|atm|(?:${TORPEDO_FAMILY}|${ROCKETS})[\s-]?\d`,
  'i',
);
const MISSILE_RACK = new RegExp(
  String.raw`(?:lrm|srm|mrm|atm|mml|${TORPEDO_FAMILY}|${ROCKETS})[\s-]?(\d+)`,
  'i',
);
const HAG_RACK = /(?<![a-z])hag[\s/-]?(20|30|40)(?!\d)/i;

// ISSilverBulletGauss.java:80: the pellets of every shot.
const SILVER_BULLET_PELLETS = 15;
const MACHINE_GUN_ARRAY = /machine gun array \((\d)\)/i;

function rackIn(
  pattern: RegExp,
  weaponId: string,
  weaponName: string,
): number | undefined {
  const match = weaponTypeText(weaponId, weaponName).match(pattern);
  const size = match ? parseInt(match[1], 10) : 0;
  return size > 0 ? size : undefined;
}

/** True for LRM/SRM/MRM/ATM/MML/rocket and torpedo mounts. */
export function isMissileClusterWeapon(
  weaponId: string,
  weaponName: string,
): boolean {
  return MISSILE_FAMILY.test(weaponTypeText(weaponId, weaponName));
}

/** Rack size of a missile launcher; else undefined. */
export function missileRackSize(
  weaponId: string,
  weaponName: string,
): number | undefined {
  return rackIn(MISSILE_RACK, weaponId, weaponName);
}

function hyperAssaultGaussRack(
  weaponId: string,
  weaponName: string,
): number | undefined {
  return rackIn(HAG_RACK, weaponId, weaponName);
}

/**
 * The Silver Bullet Gauss rifle, which only fires cluster rounds: LB-X pellets
 * from a gun with a single kind of round (ISSilverBulletGauss.java:123).
 */
export function isSilverBulletGauss(
  weaponId: string,
  weaponName: string,
): boolean {
  return /silver bullet|^sbgr\b/i.test(weaponTypeText(weaponId, weaponName));
}

/** Guns a machine gun array fires together (`linkMachineGunArrays`). */
export function machineGunArraySize(
  weaponId: string,
  weaponName: string,
): number | undefined {
  return rackIn(MACHINE_GUN_ARRAY, weaponId, weaponName);
}

/** Rounds one shot spends: one for each gun of a machine gun array. */
export function roundsPerShot(weaponId: string, weaponName: string): number {
  return machineGunArraySize(weaponId, weaponName) ?? 1;
}

/**
 * Projectiles a weapon rolls on the cluster table with every shot: a missile
 * rack, the guns of a machine gun array, the pellets of a Silver Bullet Gauss
 * rifle, or the slugs of a Hyper-Assault Gauss rifle (HAGWeaponHandler.java,
 * 48fcb2f64), which is no missile and which an anti-missile system ignores.
 */
export function clusterRackSize(
  weaponId: string,
  weaponName: string,
): number | undefined {
  const guns = machineGunArraySize(weaponId, weaponName);
  // An array down to one gun hits with it (MGAWeaponHandler.java:140).
  if (guns !== undefined) return guns > 1 ? guns : undefined;
  if (isSilverBulletGauss(weaponId, weaponName)) return SILVER_BULLET_PELLETS;
  return (
    missileRackSize(weaponId, weaponName) ??
    hyperAssaultGaussRack(weaponId, weaponName)
  );
}

// CLHAG20.java:64-65, CLHAG30.java and CLHAG40.java alike.
const HAG_SHORT_RANGE = 8;
const HAG_MEDIUM_RANGE = 16;

/**
 * Cluster roll modifier of the weapon itself. MegaMek 48fcb2f64: a
 * Hyper-Assault Gauss rifle gains 2 up to short range and loses 2 beyond medium
 * range (HAGWeaponHandler.java, calcHits); a prototype rocket launcher loses 1
 * (PrototypeRLHandler.java).
 */
export function weaponClusterModifier(
  weaponId: string,
  weaponName: string,
  range: number | undefined,
): number {
  if (hyperAssaultGaussRack(weaponId, weaponName) !== undefined) {
    if (range === undefined) return 0;
    if (range <= HAG_SHORT_RANGE) return 2;
    return range > HAG_MEDIUM_RANGE ? -2 : 0;
  }
  const text = weaponTypeText(weaponId, weaponName);
  return /prototype/i.test(text) && /rocket/i.test(text) ? -1 : 0;
}
