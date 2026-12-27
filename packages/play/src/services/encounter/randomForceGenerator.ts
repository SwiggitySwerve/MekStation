/**
 * Random Force Generator
 *
 * Greedy BV-budget fill algorithm for generating opposing forces.
 * Uses inverse-BV weighting so cheaper units appear more often in
 * mixed-BV scenarios, and enforces a per-chassis duplicate cap to
 * prevent homogeneous forces.
 *
 * @design greedy fill, inverse-BV weights, chassis cap, no retry loop
 */

import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { WeightedTable } from '@/simulation/core/WeightedTable';
import { TechBase } from '@/types/enums/TechBase';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IAssignment,
  type IForce,
  type IForceStats,
  createEmptyStats,
} from '@/types/force/ForceInterfaces';

// Public Types

/**
 * Options for random force generation.
 */
export interface IRandomForceOptions {
  /** Target total BV for the generated force */
  readonly bvBudget: number;
  /**
   * Fractional tolerance around bvBudget.
   * A force with total BV in [bvBudget * (1 - tolerance), bvBudget * (1 + tolerance)]
   * is considered acceptable.
   * Default: 0.05 (±5%).
   */
  readonly bvTolerance?: number;
  /** Minimum unit tonnage (inclusive). Omit to skip filter. */
  readonly tonnageMin?: number;
  /** Maximum unit tonnage (inclusive). Omit to skip filter. */
  readonly tonnageMax?: number;
  /**
   * Era year string (e.g. "3050"). When provided, only units with
   * entry.year <= Number(era) are eligible. Omit to allow all.
   */
  readonly era?: string;
  /**
   * Tech base filter. "IS" = Inner Sphere only, "Clan" = Clan only,
   * "Mixed" (or omitted) = all.
   */
  readonly techBase?: 'IS' | 'Clan' | 'Mixed';
  /**
   * Logical side identifier carried through to IParticipant records.
   * E.g. "player" or "opfor".
   */
  readonly sideId: string;
  /**
   * Desired unit count for the force.
   * The generator will fill this many slots greedily within the budget.
   */
  readonly count: number;
  /** Seeded RNG instance (injected for determinism). */
  readonly random: SeededRandom;
  /** Unit catalog to draw from. */
  readonly catalog: readonly IUnitIndexEntry[];
}

/**
 * Thrown when the filtered catalog cannot satisfy the BV budget within
 * the specified tolerance, even using the cheapest available units.
 */
export class BudgetUnsatisfiableError extends Error {
  constructor(
    /** Minimum achievable total BV (one cheapest unit per slot) */
    public readonly achievableMinBV: number,
    /** Maximum achievable total BV (most expensive unit per slot, uncapped) */
    public readonly achievableMaxBV: number,
    public readonly options: IRandomForceOptions,
  ) {
    super(
      `BV budget ${options.bvBudget} is unsatisfiable: ` +
        `achievable range [${achievableMinBV}, ${achievableMaxBV}] ` +
        `for ${options.count} units`,
    );
    this.name = 'BudgetUnsatisfiableError';
  }
}

// Internal Helpers

/**
 * Map IRandomForceOptions.techBase string to TechBase enum for comparison.
 * Returns null when no filter should be applied ("Mixed" or omitted).
 */
function resolveTechBaseFilter(
  techBase: IRandomForceOptions['techBase'],
): TechBase | null {
  if (techBase === 'IS') return TechBase.INNER_SPHERE;
  if (techBase === 'Clan') return TechBase.CLAN;
  return null; // Mixed / undefined — no filter
}

/**
 * Apply all eligibility filters to the catalog and return matching entries.
 * BV-undefined units are kept (weight = 1); the caller handles missing BV.
 */
function filterCatalog(
  catalog: readonly IUnitIndexEntry[],
  opts: IRandomForceOptions,
): IUnitIndexEntry[] {
  const eraYear = opts.era !== undefined ? Number(opts.era) : undefined;
  const techBaseFilter = resolveTechBaseFilter(opts.techBase);

  return catalog.filter((entry) => {
    // Era filter: introduction year must be <= the requested era year
    if (eraYear !== undefined && (entry.year ?? 0) > eraYear) return false;

    // Tech base filter
    if (techBaseFilter !== null && entry.techBase !== techBaseFilter)
      return false;

    // Tonnage filters
    if (opts.tonnageMin !== undefined && entry.tonnage < opts.tonnageMin)
      return false;
    if (opts.tonnageMax !== undefined && entry.tonnage > opts.tonnageMax)
      return false;

    return true;
  });
}

/**
 * Build a WeightedTable of catalog entries using inverse-BV weighting.
 * Units with lower BV get higher weight (appear more frequently when budget
 * is tight). Units without a BV value are assigned weight 1.0.
 */
function buildWeightedTable(
  entries: readonly IUnitIndexEntry[],
): WeightedTable<IUnitIndexEntry> {
  const table = new WeightedTable<IUnitIndexEntry>();
  for (const entry of entries) {
    // inverse-BV: cheaper units are proportionally more common
    const weight = 1 / Math.max(1, entry.bv ?? 1);
    table.add(weight, entry);
  }
  return table;
}

/**
 * Compute a safe (unique) assignment id for a given slot.
 */
function makeAssignmentId(forceId: string, slot: number): string {
  return `${forceId}-slot-${slot}`;
}

/**
 * Compute IForceStats from the list of selected entries.
 */
function computeStats(entries: IUnitIndexEntry[]): IForceStats {
  const base = createEmptyStats();
  const totalBV = entries.reduce((sum, e) => sum + (e.bv ?? 0), 0);
  const totalTonnage = entries.reduce((sum, e) => sum + e.tonnage, 0);
  return {
    ...base,
    totalBV,
    totalTonnage,
    assignedUnits: entries.length,
    emptySlots: 0,
  };
}

interface IGenerationSettings {
  readonly bvBudget: number;
  readonly count: number;
  readonly random: SeededRandom;
  readonly sideId: string;
  readonly duplicateChassisCap: number;
  readonly lowerBound: number;
  readonly upperBound: number;
}

interface IBudgetBounds {
  readonly achievableMinBV: number;
  readonly achievableMaxBV: number;
}

function deriveGenerationSettings(
  opts: IRandomForceOptions,
): IGenerationSettings {
  const { bvBudget, bvTolerance = 0.05, count, random, sideId } = opts;
  // At most ceil(count / 4) units may share a chassis, and always at least 1.
  const duplicateChassisCap = Math.max(1, Math.ceil(count / 4));

  return {
    bvBudget,
    count,
    random,
    sideId,
    duplicateChassisCap,
    lowerBound: bvBudget * (1 - bvTolerance),
    upperBound: bvBudget * (1 + bvTolerance),
  };
}

function computeBudgetBounds(
  eligible: readonly IUnitIndexEntry[],
  count: number,
): IBudgetBounds {
  const sortedByCost = [...eligible].sort((a, b) => (a.bv ?? 0) - (b.bv ?? 0));
  const cheapestN = sortedByCost.slice(0, count);
  const mostExpensiveN = [...eligible]
    .sort((a, b) => (b.bv ?? 0) - (a.bv ?? 0))
    .slice(0, count);

  return {
    achievableMinBV: cheapestN.reduce((sum, entry) => sum + (entry.bv ?? 0), 0),
    achievableMaxBV: mostExpensiveN.reduce(
      (sum, entry) => sum + (entry.bv ?? 0),
      0,
    ),
  };
}

function filteredByBVRange(
  entries: readonly IUnitIndexEntry[],
  minBV: number,
  maxBV: number,
): IUnitIndexEntry[] {
  return entries.filter((entry) => {
    const bv = entry.bv ?? 0;
    return bv >= minBV && bv <= maxBV;
  });
}

function findAffordableEntries(
  remaining: readonly IUnitIndexEntry[],
  remainingBudget: number,
  slotsLeft: number,
  deficit: number,
): IUnitIndexEntry[] {
  const costs = remaining.map((entry) => entry.bv ?? 0).sort((a, b) => a - b);
  const rest = slotsLeft - 1;
  const sum = (part: readonly number[]) => part.reduce((a, b) => a + b, 0);
  // What this slot may cost so the other slots can still reach the window,
  // judged by the priciest and cheapest entries (the chassis cap is ignored).
  const priciestRest = sum(costs.slice(Math.max(0, costs.length - rest)));
  const slotMin = Math.max(0, deficit - priciestRest);
  const slotCap = Math.min(
    remainingBudget - sum(costs.slice(0, rest)),
    (remainingBudget / slotsLeft) * 2,
  );
  const heuristicMatches = filteredByBVRange(remaining, slotMin, slotCap);
  const budgetMatches = filteredByBVRange(remaining, slotMin, remainingBudget);

  return heuristicMatches.length > 0
    ? heuristicMatches
    : budgetMatches.length > 0
      ? budgetMatches
      : filteredByBVRange(remaining, 0, remainingBudget);
}

function removeChassisWhenCapped(
  remaining: readonly IUnitIndexEntry[],
  pick: IUnitIndexEntry,
  chassisCounts: Map<string, number>,
  duplicateChassisCap: number,
): IUnitIndexEntry[] {
  const chassisCount = (chassisCounts.get(pick.chassis) ?? 0) + 1;
  chassisCounts.set(pick.chassis, chassisCount);

  return chassisCount >= duplicateChassisCap
    ? remaining.filter((entry) => entry.chassis !== pick.chassis)
    : [...remaining];
}

function buildGeneratedForce(
  selected: IUnitIndexEntry[],
  settings: IGenerationSettings,
): IForce {
  const forceId = `rand-force-${settings.sideId}-${settings.random.nextInt(
    1_000_000,
  )}`;
  const now = new Date().toISOString();
  const assignments: IAssignment[] = selected.map((entry, idx) => ({
    id: makeAssignmentId(forceId, idx + 1),
    pilotId: null, // Pilot pairing done separately (Task 4.10)
    unitId: entry.id,
    position: idx === 0 ? ForcePosition.Commander : ForcePosition.Member,
    slot: idx + 1,
  }));

  return {
    id: forceId,
    name: `${settings.sideId} Force`,
    forceType: ForceType.Custom,
    status: ForceStatus.Active,
    childIds: [],
    assignments,
    stats: computeStats(selected),
    createdAt: now,
    updatedAt: now,
  };
}

// Public Generator

/**
 * Generate a random IForce drawn from the provided catalog within a BV budget.
 *
 * Each slot is drawn from an inverse-BV weighted table of the units that still
 * fit the budget, and a chassis leaves the pool once it holds ceil(count / 4)
 * units. A budget that cannot be met is tried once more with one more unit.
 *
 * @throws {BudgetUnsatisfiableError} when no attempt can satisfy the budget.
 */
export function generateRandomForce(opts: IRandomForceOptions): IForce {
  try {
    return generateRandomForceOnce(opts);
  } catch (err) {
    if (err instanceof BudgetUnsatisfiableError && opts.count > 0) {
      return generateRandomForceOnce({ ...opts, count: opts.count + 1 });
    }
    throw err;
  }
}

function generateRandomForceOnce(opts: IRandomForceOptions): IForce {
  const settings = deriveGenerationSettings(opts);
  const eligible = filterCatalog(opts.catalog, opts);

  if (eligible.length === 0) {
    throw new BudgetUnsatisfiableError(0, 0, opts);
  }

  const { achievableMinBV, achievableMaxBV } = computeBudgetBounds(
    eligible,
    settings.count,
  );
  const unsatisfiable = () =>
    new BudgetUnsatisfiableError(achievableMinBV, achievableMaxBV, opts);
  if (
    achievableMinBV > settings.upperBound ||
    achievableMaxBV < settings.lowerBound
  ) {
    throw unsatisfiable();
  }

  const chassisCounts: Map<string, number> = new Map();
  const selected: IUnitIndexEntry[] = [];
  let cumulativeBV = 0;
  let remaining = [...eligible];

  for (let slot = 0; slot < settings.count; slot++) {
    const affordable = findAffordableEntries(
      remaining,
      settings.upperBound - cumulativeBV,
      settings.count - slot,
      settings.lowerBound - cumulativeBV,
    );

    if (affordable.length === 0) {
      if (cumulativeBV >= settings.lowerBound) break;
      throw unsatisfiable();
    }

    const pick = buildWeightedTable(affordable).select(() =>
      settings.random.next(),
    );
    if (!pick) throw unsatisfiable();
    selected.push(pick);
    cumulativeBV += pick.bv ?? 0;
    remaining = removeChassisWhenCapped(
      remaining,
      pick,
      chassisCounts,
      settings.duplicateChassisCap,
    );
  }

  if (cumulativeBV < settings.lowerBound && selected.length < settings.count) {
    throw unsatisfiable();
  }

  return buildGeneratedForce(selected, settings);
}
