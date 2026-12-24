/**
 * Single pure construction owner for strict paid armor weight (`<armorWeight>` /
 * `armorTonnage`) scalar token parsing and numeric validation.
 *
 * Pure construction rules module: zero service-layer imports. Callers extract
 * trimmed BLK block lines via their boundary (`findBlkField`) and delegate
 * strict scalar validation here.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKSmallCraftFile.java:200-204`, `BLKDropshipFile.java:220-224`
 * - `BLKJumpshipFile.java:260-264`, `BLKWarshipFile.java:294-298`,
 *   `BLKSpaceStationFile.java:251-255`
 * - `BLKFile.java:1371-1373` (writes `<armorWeight>` only when paid diverges
 *   from installed on `SmallCraft` or `Jumpship` hierarchies)
 * - `BuildingBlock.java:342-372,496-500` (scalar decimal double lines)
 * - `Entity.java:17131-17137` (`setArmorTonnage` / `getLabArmorTonnage`)
 * - `TestEntity.java:584-586`, `TestAero.java:1105-1109`,
 *   `TestSmallCraft.java:844`, `TestAdvancedAerospace.java:992`
 */

import { itemAt } from '@/utils/indexed';

const STRICT_DECIMAL_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

export type StrictArmorWeightValueResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly raw: string };

export type StrictArmorWeightLinesResult =
  | { readonly present: false; readonly ok: true; readonly value: undefined }
  | { readonly present: true; readonly ok: true; readonly value: number }
  | { readonly present: true; readonly ok: false; readonly raw: string };

/**
 * Strictly validate an explicit numeric paid armor tonnage, rejecting
 * non-numbers, `NaN`, `±Infinity`, and negative values while normalizing `-0`
 * to `+0`.
 */
export function validateStrictArmorWeightNumber(
  value: unknown,
): StrictArmorWeightValueResult {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return { ok: false, raw: String(value) };
  }
  return { ok: true, value: value === 0 ? 0 : value };
}

/**
 * Strictly parse a single trimmed `<armorWeight>` decimal token.
 * Rejects non-decimal numeric literals (`0x10`, `0b10`, `0o10`), underscores,
 * Unicode whitespace, trailing characters, negative values, and non-finite
 * overflows (`1e999`); normalizes `-0` / `0.0` to `+0`.
 */
export function parseStrictArmorWeightToken(
  raw: string,
): StrictArmorWeightValueResult {
  if (!STRICT_DECIMAL_PATTERN.test(raw)) {
    return { ok: false, raw };
  }
  const validated = validateStrictArmorWeightNumber(Number(raw));
  return validated.ok ? validated : { ok: false, raw };
}

/**
 * Strictly parse the trimmed non-blank lines of a BLK `<armorWeight>` block.
 * - `undefined`: absent tag (`present: false, ok: true, value: undefined`)
 * - `lines.length !== 1`: empty or multi-line tag fails closed
 * - single line: delegated to `parseStrictArmorWeightToken`
 */
export function parseStrictArmorWeightLines(
  lines: readonly string[] | undefined,
): StrictArmorWeightLinesResult {
  if (lines === undefined) {
    return { present: false, ok: true, value: undefined };
  }
  if (lines.length !== 1) {
    return { present: true, ok: false, raw: lines.join(', ') };
  }
  const parsed = parseStrictArmorWeightToken(itemAt(lines, 0));
  if (!parsed.ok) {
    return { present: true, ok: false, raw: parsed.raw };
  }
  return { present: true, ok: true, value: parsed.value };
}
