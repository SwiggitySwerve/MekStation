/**
 * Shared record-sheet mass text formatting for vehicle and aerospace sheets.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `megameklab/src/megameklab/printing/PrintEntity.java:433-438`
 *     (`WEIGHT_SMALL_SUPPORT` prints integer kg with `" kg"`; all other units
 *     print ton-standard tonnage without a trailing unit suffix in `TONNAGE`).
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/units/EntityWeightClass.java:65,76,80-99,302-309,334-389`
 *     (`WEIGHT_SMALL_SUPPORT` applies strictly to `< 5 t` support vehicles and
 *     fixed-wing support craft).
 */

import type {
  IAerospaceRecordSheetData,
  IVehicleRecordSheetData,
} from '@/types/printing';

import { formatTonnage, roundTonnage } from '@/utils/physical/tonnage';
import {
  formatKilograms,
  usesSmallSupportKilogramReadout,
  type SmallSupportMassContext,
} from '@/utils/physical/unitMassFormatting';

/** Only the vehicle and aerospace payloads can select small-support kilograms.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
export function recordSheetMassContext(
  data: IVehicleRecordSheetData | IAerospaceRecordSheetData,
): SmallSupportMassContext {
  return {
    tonnage: data.header.tonnage,
    isSupportVehicle: data.unitType === 'vehicle' && data.isSupportVehicle,
    isFixedWingSupport:
      data.unitType === 'aerospace' &&
      data.smallCraftMotionType === undefined &&
      data.isFixedWingSupport === true,
  };
}

/** What a vehicle or aerospace sheet prints when mass is missing, non-positive, or sub-displayable. */
export const RECORD_SHEET_MASS_UNAVAILABLE_TEXT = 'unavailable';

/**
 * Format the `TONNAGE` SVG template field (`PrintEntity.java:433-438`).
 *
 * - Genuine `< 5 t` support designs use native integer kilograms (`"4,999 kg"`).
 * - Non-small-support designs use unitless `0.01 t`-rounded tons (`"50"`, `"5"`)
 *   so hidden sub-hundredth tons are never exposed.
 * - Non-finite, non-positive, or sub-displayable values print `'unavailable'`.
 */
export function formatRecordSheetTonnageText(
  context: SmallSupportMassContext,
): string {
  const { tonnage } = context;
  if (!Number.isFinite(tonnage) || tonnage <= 0) {
    return RECORD_SHEET_MASS_UNAVAILABLE_TEXT;
  }
  if (usesSmallSupportKilogramReadout(context)) {
    const kg = Math.round(tonnage * 1000);
    if (!Number.isSafeInteger(kg) || kg <= 0) {
      return RECORD_SHEET_MASS_UNAVAILABLE_TEXT;
    }
    return formatKilograms(tonnage);
  }
  const rounded = roundTonnage(tonnage);
  if (!Number.isFinite(rounded) || rounded <= 0) {
    return RECORD_SHEET_MASS_UNAVAILABLE_TEXT;
  }
  return formatTonnage(tonnage, 0);
}

/**
 * Format the subtitle mass token for skeleton fallback SVGs (`vehicleRenderer.ts`,
 * `aerospaceRenderer.ts`): `"4,999 kg"` for genuine `< 5 t` support designs (no
 * trailing `t`), `"50t"` for ton-standard designs (matching snapshots without
 * exposing sub-hundredth tons), and `'unavailable'` when mass is invalid.
 */
export function formatRecordSheetSubtitleMass(
  context: SmallSupportMassContext,
  separator = '',
): string {
  const text = formatRecordSheetTonnageText(context);
  if (
    text === RECORD_SHEET_MASS_UNAVAILABLE_TEXT ||
    usesSmallSupportKilogramReadout(context)
  ) {
    return text;
  }
  return `${text}${separator}t`;
}
