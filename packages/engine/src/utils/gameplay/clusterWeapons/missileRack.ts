/**
 * Missile rack identification shared by the firing side (runner cluster/Streak
 * resolution, selected-AMS session cluster) and the damage previews, so a
 * hydrated mount id such as `lrm-16-0` reads as the same rack everywhere.
 *
 * The family check mirrors `isMissileWeapon` in `specialWeaponMechanics`; it is
 * kept local because that module imports this one's facade.
 */

const ROCKETS = String.raw`(?<![a-z])rl|rocket[\s-]*launcher`;
const MISSILE_FAMILY = new RegExp(
  String.raw`lrm|srm|mml|mrm|atm|(?:${ROCKETS})[\s-]?\d`,
  'i',
);
const MISSILE_RACK = new RegExp(
  String.raw`(?:lrm|srm|mrm|atm|mml|${ROCKETS})[\s-]?(\d+)`,
  'i',
);
const HAG_RACK = /(?<![a-z])hag[\s/-]?(20|30|40)(?!\d)/i;

/** Drop the trailing `-<mountIndex>` hydration adds to catalog ids. */
function mountBaseId(weaponId: string): string {
  const match = weaponId.match(/^(.+)-(\d+)$/);
  return match ? match[1] : weaponId;
}

function rackIn(
  pattern: RegExp,
  weaponId: string,
  weaponName: string,
): number | undefined {
  for (const candidate of [mountBaseId(weaponId), weaponId, weaponName]) {
    const match = candidate.match(pattern);
    if (!match) continue;
    const size = parseInt(match[1], 10);
    if (Number.isFinite(size) && size > 0) return size;
  }
  return undefined;
}

/** True for LRM/SRM/MRM/ATM/MML/rocket mounts, by base id or display name. */
export function isMissileClusterWeapon(
  weaponId: string,
  weaponName: string,
): boolean {
  return (
    MISSILE_FAMILY.test(mountBaseId(weaponId)) ||
    MISSILE_FAMILY.test(weaponName)
  );
}

/** Rack size read from the base id, the full id, then the name; else undefined. */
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
 * Projectiles a weapon rolls on the cluster table with every shot: a missile
 * rack, or the slugs of a Hyper-Assault Gauss rifle (HAGWeaponHandler.java,
 * 48fcb2f64), which is no missile and which an anti-missile system ignores.
 */
export function clusterRackSize(
  weaponId: string,
  weaponName: string,
): number | undefined {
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
  const text = `${weaponId} ${weaponName}`;
  return /prototype/i.test(text) && /rocket/i.test(text) ? -1 : 0;
}
