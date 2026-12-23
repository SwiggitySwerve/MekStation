/**
 * Shared pure native unit mass formatting for customizer status bars, dialogs,
 * and record sheets.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/units/EntityWeightClass.java:76,80-99,277-318`
 *     (`LESS_THAN_5 = Math.nextAfter(5.0, Double.NEGATIVE_INFINITY)`, Small Support Vehicle `< 5 t`)
 *   - `megamek/src/megamek/common/util/RoundWeight.java:51-52,84-88`
 *     (`NEAREST_KG` and `usesKilogramStandard(Entity)`)
 *   - `megamek/src/megamek/common/units/FixedWingSupport.java:57,74-76,131-133`
 *     (`FixedWingSupport` overrides `isSupportVehicle()` -> `true`)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `megameklab/src/megameklab/ui/generalUnit/StatusBar.java:165-173`
 *     (switches unit label to `"kg"` and displays `Math.round(tons * 1000)`)
 *   - `megameklab/src/megameklab/printing/PrintEntity.java:433-438`
 *     (`WEIGHT_SMALL_SUPPORT` formats tonnage in integer kilograms with `" kg"`)
 *
 * Precision policy (`openspec/changes/harden-unit-and-combat-rules/design.md:15`):
 * a 4.999 t small support vehicle or fixed-wing support stays below 5 t and
 * uses kilograms for both its native readout and its finished capacity.
 */

import { formatNumberWithSeparators, formatTons } from '@/utils/formatting';

export {
  type SmallSupportMassContext,
  smallSupportMassContextFromRecord,
  usesSmallSupportKilogramReadout,
} from './unitMassStandard';

/** Format a weight in tons as nearest integer kilograms (MegaMek RoundWeight.java:51-52). */
export function formatKilograms(tons: number): string {
  if (!Number.isFinite(tons)) return '—';
  const kg = Math.round(tons * 1000);
  if (!Number.isSafeInteger(kg)) return '—';
  return `${formatNumberWithSeparators(kg === 0 ? 0 : kg)} kg`;
}

/** Format an optional exact native mass in kg, or null when unavailable/unsafe. */
export function formatOptionalNativeKilograms(
  tons: number | null,
): string | null {
  if (tons === null || !Number.isFinite(tons)) return null;
  const formatted = formatKilograms(tons);
  return formatted === '—' ? null : formatted;
}

/** Format an exact native unit mass in kg for small support designs or tons otherwise. */
export function formatNativeUnitMass(
  tons: number,
  options: {
    readonly kilogramStandard: boolean;
    readonly tonPrecision?: number;
  },
): string {
  if (options.kilogramStandard) {
    return formatKilograms(tons);
  }
  return formatTons(tons, options.tonPrecision);
}

/** Label paired with a native mass readout so kg values are never titled "Tonnage". */
export function getNativeMassLabel(
  kilogramStandard: boolean,
): 'Mass' | 'Tonnage' {
  return kilogramStandard ? 'Mass' : 'Tonnage';
}
