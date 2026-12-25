/**
 * Cluster Hit Resolution
 * Cluster hit rolling, location determination and attack resolution.
 */

import type { FiringArc } from '@/types/gameplay';
import type {
  CombatLocation,
  IClusterResult,
  IClusterHitLocation,
  IWeaponAttack,
  IDiceRoll,
} from '@/types/gameplay';

import { roll2d6, determineHitLocation } from '../hitLocation';
import { rollClusterParts, countClusterHits } from './hitTable';

export { lookupClusterHits } from './hitTable';

/**
 * Roll on the cluster table for a weapon.
 */
export function rollClusterHits(clusterSize: number): {
  roll: IDiceRoll;
  hits: number;
} {
  const roll = roll2d6();
  const hits = countClusterHits(
    rollClusterParts(clusterSize, (index) =>
      index === 0 ? roll.total : roll2d6().total,
    ),
  );
  return { roll, hits };
}

/**
 * Determine hit locations for all cluster hits.
 */
export function determineClusterHitLocations(
  arc: FiringArc,
  numberOfHits: number,
  damagePerHit: number,
): IClusterHitLocation[] {
  const locations: IClusterHitLocation[] = [];

  for (let i = 0; i < numberOfHits; i++) {
    const hitResult = determineHitLocation(arc);
    locations.push({
      location: hitResult.location,
      roll: hitResult.roll,
      damage: damagePerHit,
    });
  }

  return locations;
}

/**
 * Resolve a complete cluster weapon attack.
 */
export function resolveClusterAttack(
  weapon: IWeaponAttack,
  arc: FiringArc,
): IClusterResult {
  if (!weapon.isCluster || !weapon.clusterSize) {
    throw new Error(`Weapon ${weapon.weaponName} is not a cluster weapon`);
  }

  // Roll for number of hits
  const { roll: clusterRoll, hits: hitsScored } = rollClusterHits(
    weapon.clusterSize,
  );

  // Calculate damage per hit
  const damagePerHit = weapon.damage;
  const totalDamage = hitsScored * damagePerHit;

  // Determine hit locations
  const hitDistribution = determineClusterHitLocations(
    arc,
    hitsScored,
    damagePerHit,
  );

  return {
    weapon,
    clusterRoll,
    hitsScored,
    damagePerHit,
    totalDamage,
    hitDistribution,
  };
}
