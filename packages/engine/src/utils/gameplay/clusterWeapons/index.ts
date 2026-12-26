/**
 * Cluster Weapons Module
 * Barrel export for cluster weapon mechanics.
 */

// Hit table and sizing
export {
  CLUSTER_HIT_TABLE,
  CLUSTER_SIZES,
  rollClusterParts,
  countClusterHits,
  type ClusterSize,
  getNearestClusterSize,
  lookupClusterHits,
} from './hitTable';

// Weapon sizes
export { CLUSTER_WEAPON_SIZES, getClusterSizeForWeapon } from './weaponSizes';

// Total launcher damage to landed-projectile damage
export {
  damageForProjectiles,
  projectileDamageGroups,
} from './projectileDamage';

// Missile rack identification shared by firing side and previews
export {
  clusterRackSize,
  isMissileClusterWeapon,
  machineGunArraySize,
  mechMortarShells,
  missileRackSize,
  roundsPerShot,
  weaponClusterModifier,
} from './missileRack';

// Streak weapons
export {
  isStreakLauncher,
  isStreakWeapon,
  missSpendsAmmoAndHeat,
} from './streak';
