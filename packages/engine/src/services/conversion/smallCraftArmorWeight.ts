/**
 * Single pure owner for strict native Small Craft `<armorWeight>` tag parsing
 * and explicit paid armor tonnage (`armorTonnage`) validation.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKSmallCraftFile.java:200-204` (`dataFile.exists("armorWeight")` -> `setArmorTonnage(getDataAsDouble("armorWeight")[0])`)
 * - `BLKFile.java:1371-1373` (writes `<armorWeight>` only when `getArmorWeight() != getLabArmorTonnage()`)
 * - `BuildingBlock.java:342-372,496-500` (`getDataAsDouble` / `writeBlockData(double)` scalar lines)
 * - `Entity.java:17131-17137` (`setArmorTonnage` / `getLabArmorTonnage`)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { ISmallCraft } from '@/types/unit/AerospaceInterfaces';

import { TechBase } from '@/types/enums/TechBase';
import {
  parseStrictArmorWeightLines,
  validateStrictArmorWeightNumber,
} from '@/utils/construction/aerospace/sourceArmorWeight';

import { findBlkField } from './blkConstructionFields';
import { isClanSourceChassis } from './ValueMappings';

export type BlkRawTagMap = Readonly<Record<string, string | readonly string[]>>;

export type NativeSmallCraftArmorWeightParseResult =
  | { readonly present: false; readonly ok: true; readonly value: undefined }
  | { readonly present: true; readonly ok: true; readonly value: number }
  | { readonly present: true; readonly ok: false; readonly error: string };

export type SmallCraftArmorTonnageValidationResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: string };

/**
 * Strictly validate an explicit numeric Small Craft paid armor tonnage,
 * normalizing `-0` to `0` and rejecting non-numbers, `NaN`, `Infinity`,
 * `-Infinity`, and negative values.
 */
export function validateSmallCraftArmorTonnage(
  value: unknown,
): SmallCraftArmorTonnageValidationResult {
  const validated = validateStrictArmorWeightNumber(value);
  if (!validated.ok) {
    return {
      ok: false,
      error: `Invalid SmallCraft armorWeight: ${validated.raw}`,
    };
  }
  return validated;
}

/**
 * Strictly parse a native Small Craft BLK `<armorWeight>` tag from `rawTags`.
 * Distinguishes absent tags from empty, multi-line, malformed, negative, or
 * non-finite values, and normalizes `-0` / `0.0` to `0`.
 */
export function parseNativeSmallCraftArmorWeight(
  rawTags: BlkRawTagMap | undefined,
): NativeSmallCraftArmorWeightParseResult {
  const parsed = parseStrictArmorWeightLines(
    findBlkField(rawTags, 'armorWeight'),
  );
  if (!parsed.ok) {
    return {
      present: true,
      ok: false,
      error: `Invalid SmallCraft armorWeight: ${parsed.raw}`,
    };
  }
  return parsed;
}

export type EffectiveSmallCraftPaidTonnageResult =
  | { readonly ok: true; readonly value: number | undefined }
  | { readonly ok: false; readonly error: string };

/**
 * Resolve effective paid armor tonnage for a typed `ISmallCraft` record while
 * distinguishing live edits from stale imported `nativeDoc` tags:
 *
 * 1. Explicit `armorTonnage !== undefined`: strictly validated; honored when
 *    `nativeDoc` is absent, armor-affecting facts are unchanged, or the live
 *    value differs from `nativeDoc`'s `<armorWeight>`. When `nativeDoc` is
 *    attached, armor facts changed, and `liveValue` still equals `nativeDoc`'s
 *    `<armorWeight>`, drops the ambiguous carried-over imported mass.
 * 2. Explicit own `armorTonnage: undefined`: clears the paid budget without
 *    resurrecting stale `nativeDoc` `<armorWeight>`.
 * 3. Absent own `armorTonnage` property: reads `nativeDoc` `<armorWeight>`
 *    only when armor-affecting facts are unchanged (failing closed if invalid).
 */
export function resolveEffectiveSmallCraftPaidTonnage(input: {
  readonly hasOwnArmorTonnage: boolean;
  readonly armorTonnage: unknown;
  readonly nativeRawTags: BlkRawTagMap | undefined;
  readonly nativeArmorUnchanged: boolean;
}): EffectiveSmallCraftPaidTonnageResult {
  const {
    hasOwnArmorTonnage,
    armorTonnage,
    nativeRawTags,
    nativeArmorUnchanged,
  } = input;

  if (armorTonnage !== undefined) {
    const validated = validateSmallCraftArmorTonnage(armorTonnage);
    if (!validated.ok) return validated;
    if (nativeRawTags !== undefined && !nativeArmorUnchanged) {
      const nativeParsed = parseNativeSmallCraftArmorWeight(nativeRawTags);
      if (
        nativeParsed.present &&
        nativeParsed.ok &&
        Object.is(validated.value, nativeParsed.value)
      ) {
        return { ok: true, value: undefined };
      }
    }
    return { ok: true, value: validated.value };
  }

  if (hasOwnArmorTonnage) {
    return { ok: true, value: undefined };
  }

  if (nativeRawTags === undefined || !nativeArmorUnchanged) {
    return { ok: true, value: undefined };
  }

  const nativeParsed = parseNativeSmallCraftArmorWeight(nativeRawTags);
  if (!nativeParsed.ok) return { ok: false, error: nativeParsed.error };
  return { ok: true, value: nativeParsed.value };
}

/**
 * True when all armor-affecting Small Craft facts on `unit` still match the
 * attached native BLK `nativeDoc` (`BLKFile.java:1371-1373`, `SmallCraft.java:783-796`).
 */
export function isNativeSmallCraftArmorUnchanged(
  unit: ISmallCraft,
  nativeDoc: IBlkDocument,
  isClanChassis?: boolean,
): boolean {
  const nativeMotion = nativeDoc.motionType?.toLowerCase() || 'aerodyne';
  const liveChassisIsClan = isClanChassis ?? unit.techBase === TechBase.CLAN;
  return (
    liveChassisIsClan === isClanSourceChassis(nativeDoc.type) &&
    unit.tonnage === nativeDoc.tonnage &&
    unit.structuralIntegrity === (nativeDoc.structuralIntegrity ?? 0) &&
    unit.motionType.toLowerCase() === nativeMotion &&
    unit.armorType === (nativeDoc.armorType ?? 0) &&
    unit.armorByArc.nose === (nativeDoc.armor[0] ?? 0) &&
    unit.armorByArc.rightSide === (nativeDoc.armor[1] ?? 0) &&
    unit.armorByArc.leftSide === (nativeDoc.armor[2] ?? 0) &&
    unit.armorByArc.aft === (nativeDoc.armor[3] ?? 0)
  );
}

/**
 * Single bridge for callers holding an `ISmallCraft` and optional `nativeDoc`:
 * checks armor-affecting field equality against `nativeDoc` and resolves the
 * effective paid armor tonnage without resurrecting stale native tags.
 */
export function resolveSmallCraftUnitPaidTonnage(
  unit: ISmallCraft,
  nativeDoc: IBlkDocument | undefined,
  isClanChassis?: boolean,
): EffectiveSmallCraftPaidTonnageResult {
  const nativeArmorUnchanged =
    nativeDoc !== undefined &&
    isNativeSmallCraftArmorUnchanged(unit, nativeDoc, isClanChassis);
  return resolveEffectiveSmallCraftPaidTonnage({
    hasOwnArmorTonnage: Object.hasOwn(unit, 'armorTonnage'),
    armorTonnage: unit.armorTonnage,
    nativeRawTags: nativeDoc?.rawTags,
    nativeArmorUnchanged,
  });
}
