/**
 * Force Summary — Pre-Battle Aggregation
 *
 * Pure helpers that aggregate one side's force statistics for the
 * pre-battle force comparison panel. Produces an `IForceSummary`
 * containing total BV, tonnage, heat dissipation, average pilot skill,
 * weapon DPT potential, and the active SPA roster.
 *
 * Designed to be input-agnostic: the primary entry point
 * `deriveForceSummary` takes a normalized `IForceSummaryInput` shape so
 * callers can adapt from `ISkirmishLaunchConfig`, `IAdaptedUnit[]`,
 * `IForce`, or any other source. Adapter helpers exist for the most
 * common call sites.
 */

import type { GameSide } from '@/types/gameplay';

// =============================================================================
// Public Types
// =============================================================================

/**
 * Default pilot skills used when a unit has no assigned pilot. Mirrors
 * BattleTech's "regular pilot" baseline.
 */
export const DEFAULT_GUNNERY = 4;
export const DEFAULT_PILOTING = 5;

/**
 * Heat sink type indicator used when computing dissipation. `single`
 * dissipates 1 heat per sink, `double` dissipates 2.
 */
export type HeatSinkKind = 'single' | 'double';

/**
 * One owned ability of a pilot: the stored id and the name to show.
 */
export interface IForcePilotSpa {
  readonly spaId: string;
  readonly name: string;
}

/**
 * Per-unit input shape for `deriveForceSummary`. All fields are required
 * for correct aggregation; missing data should be substituted with the
 * documented defaults at the adapter layer.
 */
export interface IForceSummaryUnitInput {
  /** Unique unit instance id (e.g. `player-0-WSP-1A`). */
  readonly unitId: string;
  /** Display designation (chassis + variant). Used for warnings only. */
  readonly designation: string;
  /** Battle Value (already computed for the variant). */
  readonly battleValue: number;
  /** Tonnage (chassis weight). */
  readonly tonnage: number;
  /** Total heat sinks installed on the unit. */
  readonly heatSinks: number;
  /** Heat sink type — drives the per-sink dissipation multiplier. */
  readonly heatSinkType: HeatSinkKind;
  /** Pilot gunnery skill (lower is better). `null` => default. */
  readonly gunnery: number | null;
  /** Pilot piloting skill (lower is better). `null` => default. */
  readonly piloting: number | null;
  /**
   * Per-weapon damage values used to compute DPT potential. Each entry
   * contributes `damage` to the total — no probability applied (this is
   * potential, not expected damage per the spec).
   */
  readonly weapons: readonly { readonly damage: number }[];
  /** A roster-only family contributes BV but has no skirmish damage model. */
  readonly damageUnavailable?: boolean;
  /**
   * Pilot's active special abilities. May be empty.
   */
  readonly spas: readonly IForcePilotSpa[];
  /**
   * Marks this entry as a placeholder for a unit that could not be
   * loaded (unknown id, missing data). The aggregator will skip the
   * unit and emit a warning.
   */
  readonly invalid?: boolean;
}

/**
 * Normalized input for `deriveForceSummary`.
 */
export interface IForceSummaryInput {
  readonly side: GameSide;
  readonly units: readonly IForceSummaryUnitInput[];
}

/**
 * Per-SPA aggregation row. `unitIds` lists every unit instance whose
 * pilot holds the SPA (unit IDs, not pilot IDs, so the panel can map
 * back to the displayed unit chip).
 */
interface IForceSummarySpaEntry {
  readonly spaId: string;
  readonly name: string;
  readonly unitIds: readonly string[];
}

/**
 * Aggregated per-side force statistics. All numeric fields default to
 * zero for an empty force; `spaSummary` defaults to an empty array.
 */
export interface IForceSummary {
  readonly side: GameSide;
  readonly totalBV: number;
  readonly totalTonnage: number;
  /** Total heat dissipation per turn (singles ×1 + doubles ×2). */
  readonly heatDissipation: number;
  /** Arithmetic mean of contributing pilots' gunnery (lower is better). */
  readonly avgGunnery: number;
  /** Arithmetic mean of contributing pilots' piloting (lower is better). */
  readonly avgPiloting: number;
  /**
   * Sum of every weapon's damage value at medium range. No probability
   * factor — pure "if every weapon hit" potential.
   */
  readonly weaponDamagePerTurnPotential: number;
  /** Active SPAs across the force, deduplicated by `spaId`. */
  readonly spaSummary: readonly IForceSummarySpaEntry[];
  /** Number of units actually contributing (skips invalid). */
  readonly unitCount: number;
  /**
   * Best-effort warnings the panel can surface. Examples:
   * - `"Force contains unknown units"` when invalid entries were skipped
   * - `"Unit has no assigned pilot"` when default skills were applied
   */
  readonly warnings: readonly string[];
}

// =============================================================================
// Derivation
// =============================================================================

/**
 * Derive a force summary from a normalized input. Skips entries flagged
 * `invalid` and emits a warning so the panel can surface a hint.
 *
 * Empty inputs return an all-zero summary — this is the supported
 * "Configure forces" placeholder state.
 */
export function deriveForceSummary(input: IForceSummaryInput): IForceSummary {
  const warnings: string[] = [];

  // Partition valid / invalid units up-front so every aggregation
  // walks the same trimmed list.
  const validUnits = input.units.filter((u) => !u.invalid);
  const skippedCount = input.units.length - validUnits.length;
  if (skippedCount > 0) {
    warnings.push('Force contains unknown units');
  }

  if (validUnits.some((unit) => unit.damageUnavailable)) {
    warnings.push(
      'Potential damage excludes units without a skirmish damage model',
    );
  }

  // Empty force shortcut — keep numeric fields zeroed, spas empty.
  // Freeze so consumers can't mutate the snapshot (Force Config
  // Stability requirement).
  if (validUnits.length === 0) {
    return Object.freeze({
      side: input.side,
      totalBV: 0,
      totalTonnage: 0,
      heatDissipation: 0,
      avgGunnery: 0,
      avgPiloting: 0,
      weaponDamagePerTurnPotential: 0,
      spaSummary: Object.freeze([]) as readonly IForceSummarySpaEntry[],
      unitCount: 0,
      warnings: Object.freeze(warnings) as readonly string[],
    });
  }

  let totalBV = 0;
  let totalTonnage = 0;
  let heatDissipation = 0;
  let weaponDamagePerTurnPotential = 0;

  let gunneryAccumulator = 0;
  let pilotingAccumulator = 0;
  let pilotedUnits = 0;
  let pilotlessFlagged = false;

  // SPA aggregator keyed by spaId. Preserves insertion order so the
  // panel renders them in the order they first appeared (stable).
  const spaMap = new Map<string, { name: string; unitIds: string[] }>();

  for (const unit of validUnits) {
    totalBV += unit.battleValue;
    totalTonnage += unit.tonnage;

    // Heat sink contribution: doubles dissipate 2 per sink, singles 1.
    const perSinkDissipation = unit.heatSinkType === 'double' ? 2 : 1;
    heatDissipation += unit.heatSinks * perSinkDissipation;

    // Pilot skills: missing pilot falls back to default 4/5 and emits
    // a warning the first time it happens (don't spam per-unit).
    const gunnery = unit.gunnery ?? DEFAULT_GUNNERY;
    const piloting = unit.piloting ?? DEFAULT_PILOTING;
    if (unit.gunnery === null || unit.piloting === null) {
      if (!pilotlessFlagged) {
        warnings.push('Unit has no assigned pilot');
        pilotlessFlagged = true;
      }
    }
    gunneryAccumulator += gunnery;
    pilotingAccumulator += piloting;
    pilotedUnits += 1;

    // DPT potential: pure sum of every weapon's medium-range damage.
    for (const weapon of unit.weapons) {
      weaponDamagePerTurnPotential += weapon.damage;
    }

    // SPA aggregation — group by spaId, dedupe unit ids per group.
    for (const spa of unit.spas) {
      const existing = spaMap.get(spa.spaId);
      if (existing) {
        if (!existing.unitIds.includes(unit.unitId)) {
          existing.unitIds.push(unit.unitId);
        }
      } else {
        spaMap.set(spa.spaId, {
          name: spa.name,
          unitIds: [unit.unitId],
        });
      }
    }
  }

  const avgGunnery = pilotedUnits > 0 ? gunneryAccumulator / pilotedUnits : 0;
  const avgPiloting = pilotedUnits > 0 ? pilotingAccumulator / pilotedUnits : 0;

  // Freeze SPA entries + their unitIds arrays so consumers can't mutate
  // the snapshot at runtime. Spec (game-session-management §
  // Force Config Stability) requires emitted configs to be immutable
  // snapshots; compile-time `readonly` is not enforced at runtime.
  const spaSummary: IForceSummarySpaEntry[] = [];
  spaMap.forEach((entry, spaId) => {
    spaSummary.push(
      Object.freeze({
        spaId,
        name: entry.name,
        unitIds: Object.freeze([...entry.unitIds]) as readonly string[],
      }),
    );
  });

  return Object.freeze({
    side: input.side,
    totalBV,
    totalTonnage,
    heatDissipation,
    avgGunnery,
    avgPiloting,
    weaponDamagePerTurnPotential,
    spaSummary: Object.freeze(spaSummary) as readonly IForceSummarySpaEntry[],
    unitCount: validUnits.length,
    warnings: Object.freeze(warnings) as readonly string[],
  });
}

// =============================================================================
// Adapter — Engine Adapted Units
// =============================================================================
