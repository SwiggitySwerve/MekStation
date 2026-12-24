import type { IWeapon } from '@/simulation/ai/types';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

/**
 * Mean cluster hits of a missile rack, an autocannon burst or a cluster round,
 * from the 2d6 cluster-hit table. The computer player, the combat projection
 * and the anti-missile assignment read these.
 *
 * Zero side effects, no dice rolls, no state mutation.
 */
import { entryAt } from '@/utils/indexed';

import { lbxRack, shotsOfMode } from '../autocannonModes';
import { pilotClusterModifier } from '../clusterWeapons/autocannonFire';
import {
  CLUSTER_SIZES,
  clusterParts,
  lookupClusterHits,
  type ClusterSize,
} from '../clusterWeapons/hitTable';
import {
  clusterRackSize,
  weaponClusterModifier,
} from '../clusterWeapons/missileRack';
import { isStreakLauncher } from '../clusterWeapons/streak';
import { getClusterSizeForWeapon } from '../clusterWeapons/weaponSizes';
import {
  getATMClusterBonus,
  getMRMClusterModifier,
  getPilotClusterModifier,
} from '../specialWeaponMechanics/missileMechanics';
import { weaponTypeText } from '../weaponTypeText';

/** The mount facts a cluster profile reads. */
type ClusterWeaponFields = Pick<IWeapon, 'id' | 'name' | 'hasApollo'> &
  Partial<Pick<IWeapon, 'shortRange' | 'mediumRange'>>;

/**
 * 2d6 probability mass (rolls 2..12). Hard-coded as the canonical
 * BattleTech distribution: P(2) = 1/36, P(3) = 2/36, ... P(7) = 6/36,
 * ... P(12) = 1/36. Sum is 1.0.
 *
 * Reasoning: we keep this as `Record<number, number>` (rather than a
 * sparse array) so we can dot-product directly against
 * `CLUSTER_HIT_TABLE` without index gymnastics.
 */
export const TWO_D6_PROBABILITY_MASS: Readonly<Record<number, number>> = {
  2: 1 / 36,
  3: 2 / 36,
  4: 3 / 36,
  5: 4 / 36,
  6: 5 / 36,
  7: 6 / 36,
  8: 5 / 36,
  9: 4 / 36,
  10: 3 / 36,
  11: 2 / 36,
  12: 1 / 36,
};

/**
 * Compute the expected (mean) hit count for a single cluster-table
 * column (rack size). Dot product of the 2d6 PMF with the cluster
 * table row for `clusterSize`.
 *
 * Pure function — kept separate so the cached lookup table can build
 * itself eagerly at module-load.
 */
function computeExpectedClusterHits(
  clusterSize: ClusterSize,
  modifier = 0,
): number {
  let sum = 0;
  for (let roll = 2; roll <= 12; roll++) {
    const hits = lookupClusterHits(roll + modifier, clusterSize);
    const pmf = TWO_D6_PROBABILITY_MASS[roll] ?? 0;
    sum += hits * pmf;
  }
  return sum;
}

/**
 * Compute the variance (not stddev) of cluster hits for a given rack
 * size.
 *
 * Variance formula: Var(X) = E[X²] − (E[X])²
 */
function computeClusterHitsVariance(
  clusterSize: ClusterSize,
  modifier = 0,
): number {
  let eXSquared = 0;
  for (let roll = 2; roll <= 12; roll++) {
    const hits = lookupClusterHits(roll + modifier, clusterSize);
    const pmf = TWO_D6_PROBABILITY_MASS[roll] ?? 0;
    eXSquared += hits * hits * pmf;
  }
  const mean = computeExpectedClusterHits(clusterSize, modifier);
  // Reasoning: rounding errors can push var slightly negative when
  // the table is degenerate (all-same hits). Clamp to zero so callers
  // can take sqrt safely.
  return Math.max(0, eXSquared - mean * mean);
}

/**
 * Pre-computed expected cluster hits indexed by rack size.
 * Built once at module load — see § 6.2 cache requirement.
 */
const EXPECTED_CLUSTER_HITS_INTERNAL: Record<number, number> = {};
const CLUSTER_HITS_VARIANCE_INTERNAL: Record<number, number> = {};
for (const size of CLUSTER_SIZES) {
  EXPECTED_CLUSTER_HITS_INTERNAL[size] = computeExpectedClusterHits(size);
  CLUSTER_HITS_VARIANCE_INTERNAL[size] = computeClusterHitsVariance(size);
}

/**
 * Public read-only view of the cached expected-cluster-hits table.
 * `expectedClusterHits[10] ≈ 6.14` for the standard TechManual table.
 */
export const expectedClusterHits: Readonly<Record<number, number>> =
  EXPECTED_CLUSTER_HITS_INTERNAL;

/** The firing pilot's abilities that move a cluster roll. */
export interface IClusterPilot {
  readonly abilities?: readonly string[];
  readonly designatedClusterWeaponType?: string;
}

/**
 * Mean damage of a hit with an autocannon in this mode: one attack roll, then
 * the cluster table for the shots of a burst or the pellets of a cluster round
 * (`autocannonFire.ts`). Any other mode does the weapon's own damage.
 */
export function averageAutocannonDamage(
  weapon: {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
    readonly shortRange: number;
    readonly mediumRange: number;
  },
  mode: WeaponFireMode | undefined,
  range?: number,
  pilot?: IClusterPilot,
): number {
  const shots = shotsOfMode(mode);
  if (shots === 1 && mode !== 'Cluster') return weapon.damage;
  const modifier = pilotClusterModifier(weapon, {
    attackerAbilities: pilot?.abilities,
    designatedClusterWeaponType: pilot?.designatedClusterWeaponType,
    attackRange: range,
  });
  return mode === 'Cluster'
    ? expectedClusterHitsForSize(
        lbxRack(weapon.id, weapon.name) ?? weapon.damage,
        modifier,
      )
    : weapon.damage * expectedClusterHitsForSize(shots, modifier);
}

/**
 * Public read-only view of the cached cluster-hit variance table.
 */
export const clusterHitsVariance: Readonly<Record<number, number>> =
  CLUSTER_HITS_VARIANCE_INTERNAL;

/**
 * Resolve the cluster rack size for an arbitrary weapon. Falls back
 * to the catalog's `getClusterSizeForWeapon` (matches the canonical
 * id list), then to common name patterns, then to `null` for plain
 * single-shot weapons.
 */
function resolveClusterSize(weapon: ClusterWeaponFields): number | null {
  const catalogHit = getClusterSizeForWeapon(weapon.id);
  if (catalogHit !== undefined) return catalogHit;

  // Defensive: weapon id may not match the catalog (mocks, custom
  // mods, Streak/IS/Clan prefixes, "(OS)" suffixes, etc.). Inspect
  // the name for a "<family>-<size>" pattern. The optional `streak`
  // / `clan` / `is` prefixes let us catch "Streak SRM-4", "Clan LRM
  // 20", "IS-LRM-15" without listing every variant in the catalog.
  const familyPattern =
    /(?:streak|clan|is)?[\s-]?(?:lrm|srm|mrm|atm|lb-?\d+-?x)[\s-]?(\d+)/i;
  const fromName = familyPattern.exec(weaponTypeText(weapon.id, weapon.name));
  if (fromName) {
    const size = Number.parseInt(fromName[1] ?? '', 10);
    if (Number.isFinite(size) && size > 1) return size;
  }
  return null;
}

/**
 * Rack size and cluster-roll modifier of a cluster weapon. Missile launchers
 * and Hyper-Assault Gauss rifles use the firing side's rack (`clusterRackSize`)
 * and modifiers; LB-X keeps the legacy name/id lookup with no modifier. The
 * modes of an autocannon are counted by `averageAutocannonDamage`.
 */
function clusterProfile(
  weapon: ClusterWeaponFields,
  range?: number,
  pilot?: IClusterPilot,
): {
  rackSize: number;
  modifier: number;
} | null {
  const missileRack = clusterRackSize(weapon.id, weapon.name, range);
  if (missileRack !== undefined) {
    return {
      rackSize: missileRack,
      modifier:
        weaponClusterModifier(weapon.id, weapon.name, range) +
        getMRMClusterModifier(
          weaponTypeText(weapon.id, weapon.name),
          weapon.hasApollo,
        ) +
        getATMClusterBonus(weaponTypeText(weapon.id, weapon.name), {}) +
        getPilotClusterModifier({
          ...pilot,
          weaponId: weapon.id,
          weaponName: weapon.name,
          range,
          shortRange: weapon.shortRange,
          mediumRange: weapon.mediumRange,
        }),
    };
  }
  const rackSize = resolveClusterSize(weapon);
  return rackSize === null ? null : { rackSize, modifier: 0 };
}

/**
 * Detect a Streak missile launcher. Streak SRM/LRM either all-hit on a
 * successful lock-on or no missiles fire.
 */
function isStreak(weapon: ClusterWeaponFields): boolean {
  return isStreakLauncher(weapon.id, weapon.name);
}

/**
 * Look up the expected cluster hits for an arbitrary rack size.
 * Independent rolls contribute additive means and variances.
 */
export function expectedClusterHitsForSize(
  rackSize: number,
  modifier: number,
): number {
  return clusterParts(rackSize).reduce(
    (sum, column) =>
      sum +
      (modifier === 0
        ? entryAt(EXPECTED_CLUSTER_HITS_INTERNAL, column)
        : computeExpectedClusterHits(column, modifier)),
    0,
  );
}

/**
 * Look up the cluster-hit variance for an arbitrary rack size.
 */
function clusterHitsVarianceForSize(
  rackSize: number,
  modifier: number,
): number {
  return clusterParts(rackSize).reduce(
    (sum, column) =>
      sum +
      (modifier === 0
        ? entryAt(CLUSTER_HITS_VARIANCE_INTERNAL, column)
        : computeClusterHitsVariance(column, modifier)),
    0,
  );
}

/**
 * Mean and stddev of the cluster-hit count of a hit.
 *
 * For non-cluster weapons this returns `{mean: 1, stddev: 0}` — every
 * shot lands one "hit" by definition.
 */
interface IClusterHitStats {
  readonly mean: number;
  readonly stddev: number;
}

export function clusterHitStats(
  weapon: ClusterWeaponFields,
  range?: number,
  pilot?: IClusterPilot,
): IClusterHitStats {
  const { rackSize = null, modifier = 0 } =
    clusterProfile(weapon, range, pilot) ?? {};
  if (rackSize === null || isStreak(weapon)) {
    if (isStreak(weapon) && rackSize !== null) {
      // Streak: all missiles hit on a lock — mean = rackSize, stddev = 0.
      return { mean: rackSize, stddev: 0 };
    }
    return { mean: 1, stddev: 0 };
  }
  const mean = expectedClusterHitsForSize(rackSize, modifier);
  const variance = clusterHitsVarianceForSize(rackSize, modifier);
  return { mean, stddev: Math.sqrt(variance) };
}
