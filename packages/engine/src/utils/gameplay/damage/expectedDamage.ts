import type { IWeapon } from '@/simulation/ai/types';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { hasAmmoForDamagePreview } from '@/utils/gameplay/ammoTracking/weapons';
/**
 * Expected Damage + Damage Variance helpers.
 *
 * Per `add-what-if-to-hit-preview` § 3, § 4, § 6: pure functions that
 * combine a weapon's damage profile with a `hitProbability` to produce
 * the statistical mean damage and stddev the "Preview Damage" toggle
 * surfaces in the WeaponSelector. Cluster weapons integrate the 2d6
 * cluster-hit-table expectation; Streak weapons treat the rack as
 * all-or-nothing; one-shot launchers respect remaining shots.
 *
 * Zero side effects, no dice rolls, no state mutation. Same input →
 * same output. The helpers are designed to be called O(N_weapons) per
 * UI render and never block on async work.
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
import { damageForProjectiles } from '../clusterWeapons/projectileDamage';
import { isStreakLauncher } from '../clusterWeapons/streak';
import { getClusterSizeForWeapon } from '../clusterWeapons/weaponSizes';
import {
  getATMClusterBonus,
  getMRMClusterModifier,
  getPilotClusterModifier,
} from '../specialWeaponMechanics/missileMechanics';
import { weaponTypeText } from '../weaponTypeText';
import { damageAtRange } from './rangeDamage';

/** The mount facts a cluster profile reads. */
type ClusterWeaponFields = Pick<
  IWeapon,
  'id' | 'name' | 'damage' | 'hasApollo'
> &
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
 * size. We keep variance internal because combining it with the
 * Bernoulli hit factor needs E[hits²] not stddev.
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
 * Stddev = sqrt(variance); we expose variance so callers can combine
 * it with the Bernoulli hit variance via the law of total variance
 * before taking the square root.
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
 * Rack, damage per projectile and all-hit (Streak) total for a cluster weapon.
 * Missile launchers and Hyper-Assault Gauss rifles use the firing side's rack
 * (`clusterRackSize`), its cluster modifier and the total ÷ rack share; LB-X
 * keeps the legacy name/id lookup and its damage unchanged. The modes of an
 * autocannon are counted by `averageAutocannonDamage`.
 */
function clusterProfile(
  weapon: ClusterWeaponFields,
  range?: number,
  pilot?: IExpectedDamageOptions['pilot'],
): {
  rackSize: number;
  modifier: number;
  perProjectile: number;
  allHitDamage: number;
} | null {
  const missileRack = clusterRackSize(weapon.id, weapon.name, range);
  if (missileRack !== undefined) {
    const total = damageAtRange(weapon.name, weapon.damage, range);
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
      perProjectile: damageForProjectiles(total, missileRack, 1),
      allHitDamage: total,
    };
  }
  const rackSize = resolveClusterSize(weapon);
  return rackSize === null
    ? null
    : {
        rackSize,
        modifier: 0,
        perProjectile: weapon.damage,
        allHitDamage: rackSize * weapon.damage,
      };
}

/**
 * Detect a Streak missile launcher. Streak SRM/LRM either all-hit on
 * a successful lock-on or no missiles fire — modeled here as
 * `expectedDamage = P(hit) × totalDamage` (the hydrated total already
 * is rackSize × damagePerMissile).
 */
function isStreak(weapon: ClusterWeaponFields): boolean {
  return isStreakLauncher(weapon.id, weapon.name);
}

/**
 * Detect a one-shot launcher. The `os-` id prefix and `(OS)` name
 * suffix are the existing repo-wide conventions.
 */
function isOneShot(weapon: IWeapon): boolean {
  return /^os-|-os$|\(os\)|one[\s-]?shot/i.test(
    weaponTypeText(weapon.id, weapon.name),
  );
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
 * Optional ammo lookup — when the caller can prove the weapon has
 * zero remaining shots (one-shot already fired, ammo bin depleted)
 * we want preview to read 0 not the rack-size estimate.
 */
export interface IExpectedDamageOptions {
  /**
   * Shots the weapon can still fire. `undefined` means "treat as
   * unlimited" for ordinary weapons; unknown-capacity missiles require
   * explicit rounds. `0` forces
   * the preview to zero so the UI can render "—".
   */
  readonly remainingShots?: number;
  /** Hexes to the target; some weapons lose damage or hits with it. */
  readonly range?: number;
  /** Abilities of the firing pilot that move the cluster roll. */
  readonly pilot?: IClusterPilot;
}

/**
 * Mean damage for a single firing of `weapon` weighted by
 * `hitProbability`.
 */
export function expectedDamage(
  weapon: IWeapon,
  hitProbability: number,
  options: IExpectedDamageOptions = {},
): number {
  // Reasoning: Probabilities outside [0, 1] would propagate garbage
  // into stddev calculations; clamp before any math runs.
  const p = Math.max(0, Math.min(1, hitProbability));
  if (p === 0) return 0;

  // One-shot launchers: if remainingShots is explicitly 0 the preview
  // should read zero (already fired). Other shot counts behave like
  // single-shot — capping at one shot per UI preview.
  if (isOneShot(weapon) && options.remainingShots === 0) return 0;

  // Catalog ammo bin empty → zero expected damage even if the
  // weapon isn't tagged one-shot. Energy weapons report `ammoPerTon =
  // -1`; known missiles with missing capacity still require explicit rounds.
  if (!hasAmmoForDamagePreview(weapon, options.remainingShots)) {
    return 0;
  }

  const damage = damageAtRange(weapon.name, weapon.damage, options.range);
  const cluster = clusterProfile(weapon, options.range, options.pilot);

  if (cluster !== null) {
    if (isStreak(weapon)) {
      // Streak: all missiles hit on a successful lock-on.
      return p * cluster.allHitDamage;
    }
    // Cluster: integrate the 2d6 cluster-table expectation over the damage
    // of one projectile (a hydrated missile total is the whole rack).
    const meanHits = expectedClusterHitsForSize(
      cluster.rackSize,
      cluster.modifier,
    );
    return p * meanHits * cluster.perProjectile;
  }

  // Default single-shot.
  return p * damage;
}

/**
 * Standard deviation of damage for a single firing.
 *
 * Reasoning for the cluster formula: total damage D = Hit × ClusterHits
 * × damage, where Hit is Bernoulli(p), ClusterHits is the cluster
 * distribution and `damage` is the damage of one projectile (the launcher
 * total ÷ rack for hydrated missiles). Using the law of total variance:
 *
 *   Var(D) = damage² × ( p × Var(C) + p × (1-p) × E[C]² )
 *
 * The first term is the cluster variance conditional on a hit; the
 * second is the Bernoulli factor on the conditional mean. Streak +
 * single-shot reduce to the simple `sqrt(p(1-p)) × totalDamage` case.
 */
export function damageVariance(
  weapon: IWeapon,
  hitProbability: number,
  options: IExpectedDamageOptions = {},
): number {
  const p = Math.max(0, Math.min(1, hitProbability));
  // Certain hit / certain miss → no variance.
  if (p === 0 || p === 1) return 0;

  if (isOneShot(weapon) && options.remainingShots === 0) return 0;
  if (!hasAmmoForDamagePreview(weapon, options.remainingShots)) {
    return 0;
  }

  const damage = damageAtRange(weapon.name, weapon.damage, options.range);
  const cluster = clusterProfile(weapon, options.range, options.pilot);

  if (cluster !== null && !isStreak(weapon)) {
    const meanHits = expectedClusterHitsForSize(
      cluster.rackSize,
      cluster.modifier,
    );
    const varianceHits = clusterHitsVarianceForSize(
      cluster.rackSize,
      cluster.modifier,
    );
    const d = cluster.perProjectile;
    // Var(D) = d² × (p × Var(C) + p × (1−p) × E[C]²), d = damage per projectile
    const variance =
      d * d * (p * varianceHits + p * (1 - p) * meanHits * meanHits);
    return Math.sqrt(Math.max(0, variance));
  }

  if (cluster !== null && isStreak(weapon)) {
    // Streak: all-or-nothing → Bernoulli(p) × all-hit damage.
    return Math.sqrt(p * (1 - p)) * cluster.allHitDamage;
  }

  // Single-shot Bernoulli: stddev = sqrt(p(1-p)) × damage.
  return Math.sqrt(p * (1 - p)) * damage;
}

/**
 * Mean and stddev of the cluster-hit count alone (excluding the
 * Bernoulli hit factor). Useful when the UI wants to show "expected
 * missiles to land" alongside expected damage.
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
  pilot?: IExpectedDamageOptions['pilot'],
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
