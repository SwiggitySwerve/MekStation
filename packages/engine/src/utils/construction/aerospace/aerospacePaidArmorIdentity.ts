/**
 * Single pure rule owner for portable uniform aerospace paid armor tonnage
 * (`armor.paidTonnage`) divergence detection on save and restoration on reopen.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:584-586,600-616` (`getWeightArmor` vs `getWeightAllocatedArmor`)
 * - `TestAero.java:1105-1109` (uniform ASF/CF charges paid `getLabArmorTonnage()`; patchwork charges `getWeightAllocatedArmor()`)
 * - `TestSmallCraft.java:844` (SmallCraft charges paid `getLabArmorTonnage()`)
 * - `TestSupportVehicle.java:773-774,1563-1565` (FixedWingSupport charges installed `supportVee.getArmorWeight()`)
 * - `BLKFile.java:1371-1373` (writes `<armorWeight>` only when `getArmorWeight() != getLabArmorTonnage()`)
 * - `BLKSmallCraftFile.java:200-204` (restores explicit `<armorWeight>` on load, else installed `getArmorWeight()`)
 * - `BLKAeroSpaceFighterFile.java:212`, `BLKConvFighterFile.java:174`, `BLKFixedWingSupportFile.java:168`
 *
 * Pinned MegaMekLab authority (`62bf19360382049e2e6a1e8f24e859e27bdc5878`):
 * - `ASStructureTab.java:474-485,748-754`
 * - `largeAero/DSStructureTab.java:536-543`
 */

import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { TechBase } from '@/types/enums/TechBase';
import type { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { computeVehicleArmorWeight } from '@/utils/construction/vehicle/armor';
import { atTonnageBoundary } from '@/utils/physical/tonnage';

import { smallCraftArmorWeight } from './armor';
import { isFwsArmorStatePatchwork } from './fwsArmorIdentity';

export interface IAerospaceInstalledArmorFacts {
  readonly aerospaceSubType: AerospaceSubType;
  readonly isFixedWingSupport?: boolean;
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly chassisTechBase?: TechBase;
  readonly motionType: AerospaceMotionType;
  readonly structuralIntegrity: number;
  readonly armorType: ArmorTypeEnum;
  readonly smallCraftArmorType?: string;
  readonly smallCraftArmorTechBase?: TechBase;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
  readonly armorPoints: number;
}

export type AerospacePaidArmorSaveState = Pick<
  AerospaceState,
  | 'aerospaceSubType'
  | 'isFixedWingSupport'
  | 'tonnage'
  | 'techBase'
  | 'chassisTechBase'
  | 'motionType'
  | 'structuralIntegrity'
  | 'armorType'
  | 'smallCraftArmorType'
  | 'smallCraftArmorTechBase'
  | 'armorTypeByArc'
  | 'barRating'
  | 'barMaterialRating'
  | 'armorAllocation'
  | 'armorTonnage'
>;

export interface IAerospaceReopenArmorRecord {
  readonly paidTonnage?: unknown;
  readonly armorWeight?: unknown;
}

export interface IAerospaceReopenPaidArmorContext {
  readonly isSmallCraft: boolean;
  readonly isFixedWingSupport: boolean;
  readonly armorType: ArmorTypeEnum;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
  readonly barRating?: number;
  readonly barMaterialRating?: number;
}

function normalizeNonNegativeTonnage(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value === 0 ? 0 : value;
}

/**
 * True only for uniform editable aerospace designs whose charged weight uses
 * paid `getLabArmorTonnage()` (ASF, ConventionalFighter, SmallCraft).
 * Excludes FixedWingSupport (`TestSupportVehicle.java:1563-1565`) and
 * Patchwork (`TestAero.java:1105-1107`).
 */
export function isUniformPaidArmorAerospace(input: {
  readonly isFixedWingSupport?: boolean;
  readonly armorType?: ArmorTypeEnum | number;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
  readonly barRating?: number;
  readonly barMaterialRating?: number;
}): boolean {
  if (
    input.isFixedWingSupport === true ||
    input.barRating !== undefined ||
    input.barMaterialRating !== undefined
  ) {
    return false;
  }
  return !isFwsArmorStatePatchwork(input);
}

/**
 * Sum finite non-negative arc armor points; returns `NaN` on any invalid arc
 * entry so callers fail closed instead of synthesizing a bogus tonnage.
 */
export function sumAerospaceArmorAllocation(
  allocation: Readonly<Record<string, number>>,
): number {
  let total = 0;
  for (const points of Object.values(allocation)) {
    if (typeof points !== 'number' || !Number.isFinite(points) || points < 0) {
      return Number.NaN;
    }
    total += points;
  }
  return total;
}

/**
 * Compute installed/allocated armor tonnage for an editable aerospace design
 * (SmallCraft via `smallCraftArmorWeight`, FWS placeholder `0`, uniform/fallback
 * Fighter via `computeVehicleArmorWeight`).
 */
export function computeInstalledAerospaceArmorTonnage(
  facts: IAerospaceInstalledArmorFacts,
): number {
  if (facts.aerospaceSubType === AerospaceSubType.SMALL_CRAFT) {
    return smallCraftArmorWeight(
      {
        tonnage: facts.tonnage,
        techBase: facts.chassisTechBase ?? facts.techBase,
        armorType: facts.armorType,
        smallCraftArmorType: facts.smallCraftArmorType,
        smallCraftArmorTechBase: facts.smallCraftArmorTechBase,
        motionType: facts.motionType,
        structuralIntegrity: facts.structuralIntegrity,
      },
      facts.armorPoints,
    );
  }
  if (facts.isFixedWingSupport === true) {
    return 0;
  }
  return computeVehicleArmorWeight(facts.armorPoints, facts.armorType);
}

/**
 * True when finite non-negative `paidTonnage` meaningfully diverges from
 * `installedTonnage` beyond binary64 ULP boundary noise (`atTonnageBoundary`).
 */
export function hasMeaningfulAerospacePaidArmorDivergence(
  paidTonnage: number,
  installedTonnage: number,
): boolean {
  const paid = normalizeNonNegativeTonnage(paidTonnage);
  const installed = normalizeNonNegativeTonnage(installedTonnage);
  if (paid === undefined || installed === undefined) return false;
  return !atTonnageBoundary(paid, installed);
}

/**
 * Return `{ paidTonnage }` ONLY for uniform ASF, ConventionalFighter, and
 * SmallCraft when `state.armorTonnage` meaningfully diverges from installed
 * allocated armor tonnage (including explicit `0`). Returns `{}` for matching
 * stock allocations, FixedWingSupport, Patchwork, and invalid/unsupported inputs.
 */
export function serializeAerospacePaidArmorFields(
  state: AerospacePaidArmorSaveState,
): { readonly paidTonnage?: number } {
  if (!isUniformPaidArmorAerospace(state)) return {};
  const paid = normalizeNonNegativeTonnage(state.armorTonnage);
  if (paid === undefined) return {};
  const armorPoints = sumAerospaceArmorAllocation(state.armorAllocation);
  if (!Number.isFinite(armorPoints)) return {};

  let installed: number;
  try {
    installed = computeInstalledAerospaceArmorTonnage({
      ...state,
      armorPoints,
    });
  } catch {
    return {};
  }
  if (!hasMeaningfulAerospacePaidArmorDivergence(paid, installed)) {
    return {};
  }
  return { paidTonnage: paid };
}

/**
 * Restore explicit portable paid armor tonnage on reopen (including `0`) for
 * uniform ASF, ConventionalFighter, and SmallCraft, retaining explicit native
 * SmallCraft `armorWeight` fallback when `paidTonnage` is absent.
 * Always returns `undefined` for FixedWingSupport, Patchwork, or invalid values.
 */
export function resolveAerospaceReopenPaidArmorTonnage(
  armor: IAerospaceReopenArmorRecord | undefined,
  context: IAerospaceReopenPaidArmorContext,
): number | undefined {
  if (!armor || !isUniformPaidArmorAerospace(context)) {
    return undefined;
  }
  const explicitPaid = normalizeNonNegativeTonnage(armor.paidTonnage);
  if (explicitPaid !== undefined) {
    return explicitPaid;
  }
  if (context.isSmallCraft) {
    return normalizeNonNegativeTonnage(armor.armorWeight);
  }
  return undefined;
}
