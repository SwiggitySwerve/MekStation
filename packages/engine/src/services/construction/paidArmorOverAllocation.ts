/**
 * Shared BattleMech paid-armor over-allocation validation adapter for legacy
 * construction (`ValidationService`) and serialized factory (`UnitFactoryService`)
 * callers.
 *
 * Delegates over-allocation math to the existing single validation owner
 * (`validateBattleMechArmorLimits`) and uniform paid-tonnage resolution to the
 * existing single paid-armor owner (`resolveExplicitUniformPaidArmorTonnage`).
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestMek.java:682-712` (`:705-709` non-patchwork over-allocation:
 *     `!getEntity().hasPatchworkArmor() && (getEntity().getLabTotalArmorPoints() < getEntity().getTotalOArmor())`)
 *   - `units/Entity.java:17135-17147` (`getLabArmorTonnage()`,
 *     `getLabTotalArmorPoints()` = `floor(armorPerTon * armorTonnage)`)
 *   - `verifier/TestEntity.java:584-586,600-616` (`getWeightArmor()` paid vs
 *     patchwork `getWeightAllocatedArmor()`)
 */

import type { IPaidArmorSource } from '@/services/units/unitLoaderService/paidArmorTonnage';
import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { TechBase } from '@/types/enums/TechBase';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { IBattleMechArmorOverAllocationIssue } from '@/utils/validation/mechArmorValidation';

import { resolveArmorType } from '@/services/units/unitLoaderService/componentMappers';
import { resolveExplicitUniformPaidArmorTonnage } from '@/services/units/unitLoaderService/paidArmorTonnage';
import { validateBattleMechArmorLimits } from '@/utils/validation/mechArmorValidation';

export interface IPaidArmorOverAllocationInput {
  readonly tonnage?: number;
  readonly configuration?: MechConfiguration;
  readonly frankenStructure?: Pick<ISerializedStructure, 'locationTonnage'>;
  readonly totalArmorPoints: number;
  readonly armorType: ArmorTypeEnum | string;
  readonly techBase: TechBase;
  readonly sourceArmor?: IPaidArmorSource;
  readonly explicitArmorTonnage?: number;
}

/**
 * Validate a BattleMech for uniform paid-armor over-allocation via the single
 * existing `validateBattleMechArmorLimits` owner.
 *
 * - Explicit uniform `paidTonnage` / `armorTonnage` (including `0`) is checked
 *   against `totalArmorPoints`.
 * - Patchwork armor and omitted paid tonnage return `[]`.
 * - Non-finite / negative explicit paid tonnage returns `[]` here (weight
 *   validation fails closed separately).
 * - Handwritten armor strings (e.g. `'Ferro-Fibrous'`, `'FERRO_FIBROUS'`) are
 *   resolved with `techBase` without inventing `Standard` for unknown types.
 */
export function validatePaidArmorOverAllocation(
  input: IPaidArmorOverAllocationInput,
): readonly IBattleMechArmorOverAllocationIssue[] {
  const resolvedArmorType =
    resolveArmorType(String(input.armorType), input.techBase) ??
    String(input.armorType);
  const paidSource: IPaidArmorSource | undefined =
    input.explicitArmorTonnage !== undefined
      ? { ...input.sourceArmor, paidTonnage: input.explicitArmorTonnage }
      : input.sourceArmor;
  const paidArmorTonnage = resolveExplicitUniformPaidArmorTonnage(
    resolvedArmorType,
    paidSource,
  );
  if (paidArmorTonnage === undefined || !Number.isFinite(paidArmorTonnage)) {
    return [];
  }

  return validateBattleMechArmorLimits({
    tonnage: input.tonnage,
    configuration: input.configuration,
    frankenStructure: input.frankenStructure,
    totalArmorPoints: input.totalArmorPoints,
    armorTonnage: paidArmorTonnage,
    armorType: resolvedArmorType,
    sourceArmorType: input.sourceArmor?.type,
  }).filter(
    (issue): issue is IBattleMechArmorOverAllocationIssue =>
      issue.kind === 'over-allocation',
  );
}
