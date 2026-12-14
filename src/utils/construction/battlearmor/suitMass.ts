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

import { getBattleArmorMaxTrooperMassKg } from './mass';
import {
  deriveBattleArmorSourceMass,
  type BattleArmorBlkSource,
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

export { battleArmorPatchAffectsSuitMass, type BattleArmorSuitMassStateInput };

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

function makeUnavailableReport(input: {
  readonly weightClass?: BattleArmorWeightClassLabel;
  readonly squadSize?: number;
  readonly reason: string;
}): BattleArmorSuitMassReport {
  const classBudgetPerSuitKg =
    input.weightClass !== undefined
      ? getBattleArmorMaxTrooperMassKg(input.weightClass)
      : Number.NaN;
  const squadTransportTons =
    input.squadSize !== undefined &&
    Number.isInteger(input.squadSize) &&
    input.squadSize > 0
      ? input.squadSize
      : Number.NaN;
  const squadClassBudgetTons =
    Number.isFinite(classBudgetPerSuitKg) && Number.isFinite(squadTransportTons)
      ? (classBudgetPerSuitKg / 1000) * squadTransportTons
      : Number.NaN;

  return {
    available: false,
    perSuitMassKg: Number.NaN,
    minSuitMassKg: Number.NaN,
    maxSuitMassKg: Number.NaN,
    trooperMassesKg: [],
    isHeterogeneous: false,
    classBudgetPerSuitKg,
    squadClassBudgetTons,
    squadActualMassTons: Number.NaN,
    squadTransportTons,
    unavailableReason: input.reason,
  };
}

function summarizeBattleArmorSourceMassFacts(
  facts: BattleArmorSourceMassFacts,
  weightClass?: BattleArmorWeightClassLabel,
  squadSize?: number,
): BattleArmorSuitMassReport {
  const classBudgetPerSuitKg =
    weightClass !== undefined
      ? getBattleArmorMaxTrooperMassKg(weightClass)
      : Number.NaN;
  const squadTransportTons =
    squadSize !== undefined && Number.isInteger(squadSize) && squadSize > 0
      ? squadSize
      : facts.troopers.length > 0
        ? facts.troopers.length
        : Number.NaN;
  const squadClassBudgetTons =
    facts.quantities.weightDesign ??
    (Number.isFinite(classBudgetPerSuitKg) &&
    Number.isFinite(squadTransportTons)
      ? (classBudgetPerSuitKg / 1000) * squadTransportTons
      : Number.NaN);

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
    return {
      available: false,
      perSuitMassKg: Number.NaN,
      minSuitMassKg: Number.NaN,
      maxSuitMassKg: Number.NaN,
      trooperMassesKg: [],
      isHeterogeneous: false,
      classBudgetPerSuitKg,
      squadClassBudgetTons,
      squadActualMassTons: Number.NaN,
      squadTransportTons,
      unavailableReason:
        reasons.join('; ') || 'Battle Armor suit mass is unavailable',
    };
  }

  const trooperMassesKg = facts.troopers.map((t) => Math.round(t.total * 1000));
  if (trooperMassesKg.some((kg) => !Number.isFinite(kg) || kg <= 0)) {
    return {
      available: false,
      perSuitMassKg: Number.NaN,
      minSuitMassKg: Number.NaN,
      maxSuitMassKg: Number.NaN,
      trooperMassesKg: [],
      isHeterogeneous: false,
      classBudgetPerSuitKg,
      squadClassBudgetTons,
      squadActualMassTons: Number.NaN,
      squadTransportTons,
      unavailableReason: 'Derived Battle Armor per-suit mass is non-positive',
    };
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
    classBudgetPerSuitKg,
    squadClassBudgetTons,
    squadActualMassTons: facts.roundedTotal,
    squadTransportTons,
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
    return makeUnavailableReport({
      weightClass: state.weightClass,
      squadSize: state.squadSize,
      reason: projected.reason,
    });
  }
  const facts = deriveBattleArmorSourceMass(projected.source);
  return summarizeBattleArmorSourceMassFacts(
    facts,
    state.weightClass,
    state.squadSize,
  );
}
