import { weaponTypeText } from '../weaponTypeText';
import { isSilverBulletGauss, machineGunArraySize } from './missileRack';

/**
 * Hydrated missile weapons carry the whole launcher's damage in
 * `IWeapon.damage` (LRM 16 = 16, SRM 6 = 12). This converts that total to the
 * damage of the projectiles that landed. Inputs that are already damage per hit
 * (`damagePerHit`, `damagePerMissile`) must not pass through it.
 */
export function damageForProjectiles(
  totalDamage: number,
  rackSize: number,
  landedProjectiles: number,
): number {
  return (totalDamage / rackSize) * landedProjectiles;
}

/** ATM damage points per hit location (CoreRulesWeapons.java:62-64). */
const ATM_GROUP_DAMAGE = 6;
/** Projectiles of one damage point that hit a location together. */
const PROJECTILES_PER_GROUP = 5;

/**
 * Damage of each group of projectiles that strikes its own location. MegaMek
 * 48fcb2f64: LRM, MRM, rocket, Streak LRM and Hyper-Assault Gauss projectiles
 * land in fives (MissileWeaponHandler.java:303, HAGWeaponHandler.java,
 * StreakLRMHandler.java:90); SRMs, which do two points, land one by one
 * (SRMHandler.java:82, StreakHandler.java:92); an ATM salvo is split by damage
 * (ATMHandler.java:123-125); the guns of an array all hit one location
 * (MGAWeaponHandler.java:178-184), and Silver Bullet pellets each find
 * their own (LBXHandler.java, WeaponHandler.calculateNumCluster).
 */
export function projectileDamageGroups(input: {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly perProjectile: number;
  readonly landedDamage: number;
}): readonly number[] {
  const { landedDamage, perProjectile } = input;
  if (machineGunArraySize(input.weaponId, input.weaponName) !== undefined) {
    return [landedDamage];
  }
  let groupDamage = perProjectile * PROJECTILES_PER_GROUP;
  if (/atm/i.test(weaponTypeText(input.weaponId, input.weaponName))) {
    groupDamage = ATM_GROUP_DAMAGE;
  } else if (
    perProjectile > 1 ||
    isSilverBulletGauss(input.weaponId, input.weaponName)
  ) {
    groupDamage = perProjectile;
  }
  if (!(landedDamage > 0)) return [landedDamage];
  return Array.from(
    { length: Math.ceil(landedDamage / groupDamage) },
    (_, index) => Math.min(groupDamage, landedDamage - index * groupDamage),
  );
}
