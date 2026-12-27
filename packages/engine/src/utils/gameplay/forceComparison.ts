/** Deltas of two force summaries, read with `getDecisionHint` and `formatDelta`. */

import type { IForceSummary } from './forceSummary';

// Public Types

/** Severity tier driving the panel's visual accent and decision hint. */
export type DeltaSeverity = 'low' | 'moderate' | 'high';

/** Single delta entry — signed value plus computed severity. */
interface IForceDelta {
  readonly value: number;
  readonly severity: DeltaSeverity;
}

type ForceSkillMetric = 'avgGunnery' | 'avgPiloting';

export type ForceComparisonMetric =
  | 'totalBV'
  | 'totalTonnage'
  | 'heatDissipation'
  | ForceSkillMetric
  | 'weaponDamagePerTurnPotential';

/** A skill has no difference while a side has no pilot whose skill is known. */
type ForceDeltas = Readonly<
  Record<Exclude<ForceComparisonMetric, ForceSkillMetric>, IForceDelta> &
    Record<ForceSkillMetric, IForceDelta | null>
>;

interface IForceComparison {
  readonly player: IForceSummary;
  readonly opponent: IForceSummary;
  readonly deltas: ForceDeltas;
  /**
   * `max(player.totalBV, opponent.totalBV) /
   *  min(player.totalBV, opponent.totalBV)`. Defaults to 1 when either
   * side has zero BV (avoids divide-by-zero, panel reads as "no
   * imbalance" until both sides are configured).
   */
  readonly bvRatio: number;
}

// Severity Thresholds (per spec § 3.4)

const BV_RATIO_HIGH = 1.25;
const BV_RATIO_MODERATE = 1.1;

const TONNAGE_PCT_HIGH = 0.2;
const TONNAGE_PCT_MODERATE = 0.1;

const SKILL_DELTA_HIGH = 1.0;
const SKILL_DELTA_MODERATE = 0.5;

const DPT_PCT_HIGH = 0.25;
const DPT_PCT_MODERATE = 0.15;

const HEAT_PCT_HIGH = 0.3;
const HEAT_PCT_MODERATE = 0.15;

/** Order of the severity tiers, worst highest. */
const SEVERITY_RANK: Record<DeltaSeverity, number> = {
  low: 0,
  moderate: 1,
  high: 2,
};

// Severity Helpers

/**
 * BV severity, driven by the max / min ratio whichever side leads: above 1.25
 * is `high`.
 */
function bvSeverity(bvRatio: number): DeltaSeverity {
  if (bvRatio > BV_RATIO_HIGH) return 'high';
  if (bvRatio >= BV_RATIO_MODERATE) return 'moderate';
  return 'low';
}

/**
 * Delta of tonnage / DPT / heat, with severity as its share of the larger side;
 * `low` when both sides are zero.
 */
function pctDelta(
  player: number,
  opponent: number,
  highThreshold: number,
  moderateThreshold: number,
): IForceDelta {
  const value = player - opponent;
  const max = Math.max(Math.abs(player), Math.abs(opponent));
  const pct = max === 0 ? 0 : Math.abs(value) / max;
  // Inclusive comparison (>=) so boundary values (e.g. exactly 20% for
  // tonnage, 25% for DPT) land on the higher severity tier. Matches
  // the spec scenario "100 vs 125 tonnage → high" where the ratio is
  // 25/125 = 0.20 exactly.
  const severity =
    pct >= highThreshold
      ? 'high'
      : pct >= moderateThreshold
        ? 'moderate'
        : 'low';
  return { value, severity };
}

/**
 * Skill severity — pilot skill deltas use absolute thresholds (1.0 →
 * high, 0.5 → moderate). Lower skill values are better in BattleTech,
 * but severity is computed on the absolute delta because the panel
 * decides which side has the advantage separately.
 */
function skillSeverity(delta: number): DeltaSeverity {
  const abs = Math.abs(delta);
  if (abs >= SKILL_DELTA_HIGH) return 'high';
  if (abs >= SKILL_DELTA_MODERATE) return 'moderate';
  return 'low';
}

function skillDelta(
  player: number | null,
  opponent: number | null,
): IForceDelta | null {
  if (player === null || opponent === null) return null;
  const value = player - opponent;
  return { value, severity: skillSeverity(value) };
}

/**
 * Diff two force summaries. An empty side's totals count as zero before the
 * subtraction; a skill nobody knows has no delta.
 *
 * Convention: `deltas[*].value = player − opponent`. For pilot skill
 * (gunnery / piloting) lower is better, so a negative value means the
 * player has the skill advantage. The panel inverts the rendered
 * "advantage" label for these two metrics — see `isPlayerAdvantage`.
 */
export function compareForces(
  player: IForceSummary,
  opponent: IForceSummary,
): IForceComparison {
  const bvDelta = player.totalBV - opponent.totalBV;
  const bvMax = Math.max(player.totalBV, opponent.totalBV);
  const bvMin = Math.min(player.totalBV, opponent.totalBV);
  const bvRatio = bvMin > 0 ? bvMax / bvMin : 1;

  const deltas: ForceDeltas = {
    totalBV: { value: bvDelta, severity: bvSeverity(bvRatio) },
    totalTonnage: pctDelta(
      player.totalTonnage,
      opponent.totalTonnage,
      TONNAGE_PCT_HIGH,
      TONNAGE_PCT_MODERATE,
    ),
    heatDissipation: pctDelta(
      player.heatDissipation,
      opponent.heatDissipation,
      HEAT_PCT_HIGH,
      HEAT_PCT_MODERATE,
    ),
    avgGunnery: skillDelta(player.avgGunnery, opponent.avgGunnery),
    avgPiloting: skillDelta(player.avgPiloting, opponent.avgPiloting),
    weaponDamagePerTurnPotential: pctDelta(
      player.weaponDamagePerTurnPotential,
      opponent.weaponDamagePerTurnPotential,
      DPT_PCT_HIGH,
      DPT_PCT_MODERATE,
    ),
  };

  return { player, opponent, deltas, bvRatio };
}

// Render Helpers

/**
 * For each metric, "player advantage" means a different sign:
 * - BV / Tonnage / Heat / DPT: positive delta favors the player
 * - Gunnery / Piloting: negative delta favors the player (lower is better)
 *
 * Returns `null` for a zero delta so the panel can show a neutral
 * label.
 */
export function isPlayerAdvantage(
  metric: ForceComparisonMetric,
  delta: number,
): boolean | null {
  if (delta === 0) return null;
  if (metric === 'avgGunnery' || metric === 'avgPiloting') {
    return delta < 0;
  }
  return delta > 0;
}

/**
 * Format a delta value with appropriate sign + unit suffix for the
 * panel badge. Handles negative numbers, integer / decimal styles, and
 * the BV-specific shorthand. Examples:
 *   - `formatDelta('totalBV', 325)`     → `"+325 BV"`
 *   - `formatDelta('totalTonnage', -4.2)` → `"−4.2 tons"`
 *   - `formatDelta('avgGunnery', 0.5)`  → `"+0.5"`
 */
export function formatDelta(
  metric: ForceComparisonMetric,
  value: number,
): string {
  // U+2212, so it reads apart from a hyphen.
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  const abs = Math.abs(value);
  switch (metric) {
    case 'totalBV':
      return `${sign}${Math.round(abs).toLocaleString()} BV`;
    case 'totalTonnage':
      return `${sign}${formatNumber(abs)} tons`;
    case 'heatDissipation':
      return `${sign}${formatNumber(abs)} heat`;
    case 'weaponDamagePerTurnPotential':
      return `${sign}${formatNumber(abs)} DPT`;
    case 'avgGunnery':
    case 'avgPiloting':
      return `${sign}${abs.toFixed(1)}`;
  }
}

/**
 * Compact number formatter — integer when whole, single-decimal
 * otherwise. Avoids `4.0` when `4` would suffice.
 */
function formatNumber(n: number): string {
  if (Number.isInteger(n)) return n.toString();
  return n.toFixed(1);
}

/** The first delta of the worst severity above `low`, BV before the skills. */
function worstDelta(
  comparison: IForceComparison,
): { metric: ForceComparisonMetric; delta: IForceDelta } | null {
  const order: ForceComparisonMetric[] = [
    'totalBV',
    'avgGunnery',
    'avgPiloting',
    'weaponDamagePerTurnPotential',
    'totalTonnage',
    'heatDissipation',
  ];

  let worst: { metric: ForceComparisonMetric; delta: IForceDelta } | null =
    null;
  let topRank = 0;
  for (const metric of order) {
    const delta = comparison.deltas[metric];
    if (delta && SEVERITY_RANK[delta.severity] > topRank) {
      topRank = SEVERITY_RANK[delta.severity];
      worst = { metric, delta };
    }
  }
  return worst;
}

/**
 * Decision hint generator (spec § 8.1). Returns a one-liner derived
 * from the highest-severity delta. Never recommends swaps — neutral
 * descriptive text only.
 */
export function getDecisionHint(comparison: IForceComparison): string {
  const worst = worstDelta(comparison);
  if (!worst) {
    return 'Forces look evenly matched';
  }

  const { metric: topMetric, delta } = worst;
  const playerAdv = isPlayerAdvantage(topMetric, delta.value);
  const advLabel =
    playerAdv === null ? '' : playerAdv ? 'Player has' : 'Opponent has';

  switch (topMetric) {
    case 'totalBV': {
      // Use the BV ratio for a percentage hint — easier to read than
      // "+1234 BV".
      const pct = Math.round((comparison.bvRatio - 1) * 100);
      return `${advLabel} a ${pct}% BV advantage`;
    }
    case 'avgGunnery':
      return `${advLabel} the gunnery edge (avg ${Math.abs(delta.value).toFixed(1)} better)`;
    case 'avgPiloting':
      return `${advLabel} the piloting edge (avg ${Math.abs(delta.value).toFixed(1)} better)`;
    case 'weaponDamagePerTurnPotential':
      return `${advLabel} more damage potential per turn`;
    case 'totalTonnage':
      return `${advLabel} a tonnage advantage`;
    case 'heatDissipation':
      return `${advLabel} better heat management`;
  }
}

/**
 * Returns the highest severity present anywhere in the comparison.
 * Used by the panel header to decide whether to show a warning icon.
 */
export function getHighestSeverity(
  comparison: IForceComparison,
): DeltaSeverity {
  return worstDelta(comparison)?.delta.severity ?? 'low';
}

// Metric Display Order

/** Metric order for table rendering, as the spec lists them. */
export const FORCE_COMPARISON_METRIC_ORDER: readonly ForceComparisonMetric[] = [
  'totalBV',
  'totalTonnage',
  'heatDissipation',
  'avgGunnery',
  'avgPiloting',
  'weaponDamagePerTurnPotential',
];

/** Human-readable label per metric for the table's first column. */
export const FORCE_COMPARISON_METRIC_LABEL: Readonly<
  Record<ForceComparisonMetric, string>
> = {
  totalBV: 'Total BV',
  totalTonnage: 'Total Tonnage',
  heatDissipation: 'Heat Dissipation',
  avgGunnery: 'Avg Gunnery',
  avgPiloting: 'Avg Piloting',
  weaponDamagePerTurnPotential: 'Weapon DPT Potential',
};

/**
 * Format the raw value of a metric for display in the side columns
 * (not the delta — see `formatDelta` for that).
 */
export function formatMetricValue(
  metric: ForceComparisonMetric,
  value: number | null,
): string {
  if (value === null) return '—';
  switch (metric) {
    case 'totalBV':
      return Math.round(value).toLocaleString();
    case 'totalTonnage':
      return `${formatNumber(value)} t`;
    case 'heatDissipation':
    case 'weaponDamagePerTurnPotential':
      return formatNumber(value);
    case 'avgGunnery':
    case 'avgPiloting':
      return value.toFixed(1);
  }
}
