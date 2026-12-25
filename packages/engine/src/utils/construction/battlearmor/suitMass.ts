/**
 * Battle Armor Actual Suit Mass Owner
 *
 * Single TypeScript adapter distinguishing:
 * - Actual per-suit mass in kg (`TestBattleArmor.java:1293-1305`: `calculateWeight(i)`)
 * - Per-suit class budget cap in kg (`BattleArmor.java:1200-1201`, `EntityWeightClass.java:77,438-440`)
 * - Squad class budget in tons (`TestBattleArmor.java:523-525`: `getWeight() = getTrooperWeight() * squadSize`)
 * - Squad actual mass in tons (`TestBattleArmor.java:1308-1314`: `calculateWeightExact()`)
 * - Squad transport bay mass in tons (`BLKBattleArmorFile.java:90`: `t.setWeight(t.getSquadSize())`)
 *
 * Delegates all mass arithmetic to the single pinned owner `deriveBattleArmorSourceMass`
 * (`sourceMassAdapter.ts`). Never falls back to the class maximum cap when mass cannot
 * be reconstructed — incomplete or unresolvable inputs return `available: false` and
 * `perSuitMassKg: NaN` with an explicit limitation reason.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`.
 */

import type { BattleArmorBlkSource } from './sourceHeader';

import { getBattleArmorMaxTrooperMassKg } from './mass';
import {
  deriveBattleArmorSourceMass,
  type BattleArmorSourceMassFacts,
} from './sourceMassAdapter';
import {
  battleArmorPatchAffectsSuitMass,
  projectBattleArmorStateToBlkSource,
  type BattleArmorSuitMassStateInput,
} from './suitMassProjection';
import {
  battleArmorCodeToPersonnelWeightClass,
  type BattleArmorWeightClassLabel,
} from './weightClass';

export { battleArmorPatchAffectsSuitMass };

export interface BattleArmorSuitMassReport {
  /** True only when every structure, armor, turret, and equipment term resolved cleanly. */
  readonly available: boolean;
  /**
   * Actual per-suit mass in kg (`Math.round(total * 1000)` per `TestBattleArmor.java:1304`).
   * On heterogeneous squads this is `maxSuitMassKg`; `NaN` when unavailable.
   */
  readonly perSuitMassKg: number;
  /** Minimum per-suit mass across troopers in kg, or `NaN` when unavailable. */
  readonly minSuitMassKg: number;
  /** Maximum per-suit mass across troopers in kg, or `NaN` when unavailable. */
  readonly maxSuitMassKg: number;
  /** Per-trooper actual masses in kg (`0..squadSize-1`), empty when unavailable. */
  readonly trooperMassesKg: readonly number[];
  /** True when individual troopers have different actual per-suit masses. */
  readonly isHeterogeneous: boolean;
  /** Per-suit class budget cap in kg (`EntityWeightClass.java:77,438-440`). */
  readonly classBudgetPerSuitKg: number;
  /** Squad class budget in tons (`TestBattleArmor.java:523-525`). */
  readonly squadClassBudgetTons: number;
  /** Actual squad mass in tons (`TestBattleArmor.java:1308-1314`), or `NaN` when unavailable. */
  readonly squadActualMassTons: number;
  /** Squad transport mass in tons (`BLKBattleArmorFile.java:90`: `squadSize` tons). */
  readonly squadTransportTons: number;
  /** Explicit reason when `available` is `false`. */
  readonly unavailableReason?: string;
}

type SuitMassBudgets = Pick<
  BattleArmorSuitMassReport,
  'classBudgetPerSuitKg' | 'squadClassBudgetTons' | 'squadTransportTons'
>;

/** Class and transport budgets, known even when the actual mass is not. */
function suitMassBudgets(
  weightClass?: BattleArmorWeightClassLabel,
  squadSize?: number,
  facts?: BattleArmorSourceMassFacts,
): SuitMassBudgets {
  const classBudgetPerSuitKg =
    weightClass !== undefined
      ? getBattleArmorMaxTrooperMassKg(weightClass)
      : Number.NaN;
  const squadTransportTons =
    squadSize !== undefined && Number.isInteger(squadSize) && squadSize > 0
      ? squadSize
      : facts?.troopers.length || Number.NaN;
  return {
    classBudgetPerSuitKg,
    squadClassBudgetTons:
      facts?.quantities.weightDesign ??
      (classBudgetPerSuitKg / 1000) * squadTransportTons,
    squadTransportTons,
  };
}

function unavailableReport(
  budgets: SuitMassBudgets,
  unavailableReason: string,
): BattleArmorSuitMassReport {
  return {
    available: false,
    perSuitMassKg: Number.NaN,
    minSuitMassKg: Number.NaN,
    maxSuitMassKg: Number.NaN,
    trooperMassesKg: [],
    isHeterogeneous: false,
    ...budgets,
    squadActualMassTons: Number.NaN,
    unavailableReason,
  };
}

function summarizeBattleArmorSourceMassFacts(
  facts: BattleArmorSourceMassFacts,
  weightClass?: BattleArmorWeightClassLabel,
  squadSize?: number,
): BattleArmorSuitMassReport {
  const budgets = suitMassBudgets(weightClass, squadSize, facts);

  const reasons = [
    ...new Set(
      [
        facts.unavailable,
        facts.quantityGaps.weightDesign,
        facts.quantityGaps.weightRounded,
        ...Object.values(facts.termGaps),
        ...facts.unresolved,
      ].filter((r): r is string => Boolean(r)),
    ),
  ];

  if (
    reasons.length > 0 ||
    facts.roundedTotal === undefined ||
    !Number.isFinite(facts.roundedTotal) ||
    facts.troopers.length === 0
  ) {
    return unavailableReport(
      budgets,
      reasons.join('; ') || 'Battle Armor suit mass is unavailable',
    );
  }

  const trooperMassesKg = facts.troopers.map((t) => Math.round(t.total * 1000));
  if (trooperMassesKg.some((kg) => !Number.isFinite(kg) || kg <= 0)) {
    return unavailableReport(
      budgets,
      'Derived Battle Armor per-suit mass is non-positive',
    );
  }

  const minSuitMassKg = Math.min(...trooperMassesKg);
  const maxSuitMassKg = Math.max(...trooperMassesKg);

  return {
    available: true,
    perSuitMassKg: maxSuitMassKg,
    minSuitMassKg,
    maxSuitMassKg,
    trooperMassesKg,
    isHeterogeneous: minSuitMassKg !== maxSuitMassKg,
    ...budgets,
    squadActualMassTons: facts.roundedTotal,
  };
}

/**
 * Derive actual per-suit and squad mass from a parsed Battle Armor BLK source.
 */
export function deriveBattleArmorSuitMassFromBlkSource(
  document: BattleArmorBlkSource,
): BattleArmorSuitMassReport {
  const facts = deriveBattleArmorSourceMass(document);
  const weightClass =
    document.weightClass !== undefined
      ? battleArmorCodeToPersonnelWeightClass(document.weightClass)
      : undefined;
  return summarizeBattleArmorSourceMassFacts(
    facts,
    weightClass,
    document.trooperCount,
  );
}

/**
 * Derive actual live per-suit and squad mass from an editor `BattleArmorState`
 * by projecting it through the single pinned `deriveBattleArmorSourceMass` owner.
 */
export function deriveBattleArmorSuitMassFromState(
  state: BattleArmorSuitMassStateInput,
): BattleArmorSuitMassReport {
  const projected = projectBattleArmorStateToBlkSource(state);
  if (!projected.ok) {
    return unavailableReport(
      suitMassBudgets(state.weightClass, state.squadSize),
      projected.reason,
    );
  }
  const facts = deriveBattleArmorSourceMass(projected.source);
  return summarizeBattleArmorSourceMassFacts(
    facts,
    state.weightClass,
    state.squadSize,
  );
}
