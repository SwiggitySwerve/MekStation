/**
 * Pure weight-diagnostic message projection for WeightOverflowValidation.
 *
 * Delegates precision selection to `usesKilogramStandard` (from `unitWeight`)
 * and kilogram formatting to `formatKilograms` (from `unitMassFormatting`),
 * preserving ton-standard copy verbatim for non-kg families.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/util/RoundWeight.java:51-52,92-96`
 *     (`NEAREST_KG`, `usesKilogramStandard`)
 *   - `megamek/src/megamek/common/verifier/TestEntity.java:1078-1094,2069-2078`
 *     (`correctWeight` kg formatting and `usesKgStandard`)
 *   - `megamek/src/megamek/common/verifier/TestBattleArmor.java:1038-1043,1050-1062`
 *     (BattleArmor squad `0.25 t` allowance vs design capacity)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `megameklab/src/megameklab/ui/generalUnit/StatusBar.java:182-204`
 *     (kilogram-standard readout formatting in integer `kg`)
 */

import { formatTonnage } from '@/utils/physical/tonnage';
import { formatKilograms } from '@/utils/physical/unitMassFormatting';
import {
  type IUnitOverweightContext,
  type IUnitWeightAssessment,
  usesKilogramStandard,
} from '@/utils/validation/unitWeight';

export interface IOverweightDiagnosticFields {
  readonly message: string;
  readonly expected: string;
  readonly actual: string;
}

export interface IOverweightSuggestionDiagnosticFields extends IOverweightDiagnosticFields {
  readonly suggestion: string;
}

/** Resolve whether diagnostics for a unit record should render in kilograms. */
export function isKilogramWeightDiagnostic(
  rawCapacity: unknown,
  context?: IUnitOverweightContext,
): boolean {
  const tonnage = typeof rawCapacity === 'number' ? rawCapacity : Number.NaN;
  return usesKilogramStandard(tonnage, context);
}

/** Format an upper weight limit for `expected` fields without erasing kg precision. */
export function formatWeightExpectedLimit(
  limit: number,
  options: {
    readonly kilogramStandard: boolean;
    readonly includeTonWord?: boolean;
  },
): string {
  if (options.kilogramStandard) {
    return `<= ${formatKilograms(limit)}`;
  }
  return options.includeTonWord
    ? `<= ${formatTonnage(limit)} tons`
    : `<= ${formatTonnage(limit)}`;
}

/** Project overweight fields for `WeightOverflowValidation`. */
export function formatUniversalOverweightDiagnostic(
  assessment: IUnitWeightAssessment,
  kilogramStandard: boolean,
): IOverweightSuggestionDiagnosticFields {
  const { allocated, design, limit, excess, remaining } = assessment;
  const isFamilyTolerance = limit !== design;

  if (kilogramStandard) {
    const allocatedText = formatKilograms(allocated);
    const designText = formatKilograms(design);
    const limitText = formatKilograms(limit);
    const excessText = formatKilograms(excess);
    const designOverageText = formatKilograms(-remaining);

    return {
      message: isFamilyTolerance
        ? `Unit exceeds maximum mass limit of ${limitText} by ${excessText} (${allocatedText}/${designText} design, ${designOverageText} over design)`
        : `Unit exceeds maximum mass by ${excessText} (${allocatedText}/${designText})`,
      expected: `<= ${limitText}`,
      actual: allocatedText,
      suggestion: isFamilyTolerance
        ? `Remove at least ${excessText} to meet the ${limitText} limit (${designOverageText} to reach ${designText} design)`
        : 'Remove equipment or reduce armor/components to meet weight limit',
    };
  }

  const excessText = formatTonnage(excess, 1);
  const designOverageText = formatTonnage(-remaining, 1);
  return {
    message: isFamilyTolerance
      ? `Unit exceeds maximum tonnage limit of ${formatTonnage(limit)} tons by ${excessText} tons (${formatTonnage(allocated, 1)}/${formatTonnage(design)} tons design, ${designOverageText} tons over design)`
      : `Unit exceeds maximum tonnage by ${excessText} tons (${formatTonnage(allocated, 1)}/${formatTonnage(design)} tons)`,
    expected: `<= ${formatTonnage(limit)} tons`,
    actual: `${formatTonnage(allocated, 1)} tons`,
    suggestion: isFamilyTolerance
      ? `Remove at least ${excessText} tons to meet the ${formatTonnage(limit)} ton limit (${designOverageText} tons to reach ${formatTonnage(design)} tons design)`
      : 'Remove equipment or reduce armor/components to meet weight limit',
  };
}
