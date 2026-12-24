/**
 * Single owner of BattleMech uniform `armor.paidTonnage` persistence and resolution.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:584-586,1017-1021`: uniform `getWeightArmor()`
 *     uses paid `getLabArmorTonnage()`, while patchwork uses `getWeightAllocatedArmor()`.
 *   - `verifier/TestMek.java:705-709`: non-patchwork over-allocation compares
 *     `getLabTotalArmorPoints()` (derived from paid tonnage) against `getTotalOArmor()`.
 *   - `loaders/BLKFile.java:1371-1372`: explicit armor weight is serialized only
 *     when paid tonnage diverges from allocated armor weight.
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ui/mek/BMStructureTab.java:1597-1604`: point edits preserve uniform
 *     `armorTonnage` and recompute patchwork `armorTonnage` from points.
 */

import type { ArmorTypeEnum } from '@/types/construction/ArmorType';

import { atTonnageBoundary } from '@/utils/physical/tonnage';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { resolveEffectiveBattleMechArmorType } from '@/utils/validation/mechArmorValidation';

export interface IPaidArmorSource {
  readonly type?: string;
  readonly paidTonnage?: number;
}

/** Single-owner patchwork check delegated to `resolveEffectiveBattleMechArmorType`. */
export function isPatchworkMechArmorType(
  armorType?: ArmorTypeEnum | string,
  sourceArmorType?: string,
): boolean {
  return resolveEffectiveBattleMechArmorType(armorType, sourceArmorType)
    .isPatchwork;
}

/**
 * Resolve an explicit uniform `paidTonnage` from a serialized/live armor source.
 *
 * - Returns `undefined` for patchwork armor (patchwork always charges allocated mass)
 *   or when `paidTonnage` is absent (`undefined`).
 * - Returns the explicit non-negative tonnage (including `0`, normalizing `-0` to `0`)
 *   when present and valid.
 * - Fails closed to `Number.NaN` when `paidTonnage` is present but non-finite or negative.
 */
export function resolveExplicitUniformPaidArmorTonnage(
  armorType: ArmorTypeEnum | string | undefined,
  source?: IPaidArmorSource,
): number | undefined {
  if (isPatchworkMechArmorType(armorType, source?.type)) {
    return undefined;
  }
  const raw = source?.paidTonnage;
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'number' || !isValidWeight(raw)) {
    return Number.NaN;
  }
  return raw === 0 ? 0 : raw;
}

/**
 * Decide whether a BattleMech's live `armorTonnage` should be serialized as
 * portable `armor.paidTonnage`.
 *
 * Emits only for uniform BattleMechs with a valid non-negative `paidTonnage`
 * that meaningfully diverges from `allocatedWeight` (ignoring binary64 noise
 * via `atTonnageBoundary`). Stock matching designs, patchwork designs, and
 * matching 0-point/0-ton designs omit `paidTonnage` to preserve legacy bytes.
 */
export function getSerializablePaidArmorTonnage(
  paidTonnage: number,
  allocatedWeight: number,
  armorType: ArmorTypeEnum,
  serializedArmorType?: string,
): number | undefined {
  if (isPatchworkMechArmorType(armorType, serializedArmorType)) {
    return undefined;
  }
  if (!isValidWeight(paidTonnage)) {
    return undefined;
  }
  const normalizedPaid = paidTonnage === 0 ? 0 : paidTonnage;
  if (
    Number.isFinite(allocatedWeight) &&
    atTonnageBoundary(normalizedPaid, allocatedWeight)
  ) {
    return undefined;
  }
  return normalizedPaid;
}
