/**
 * Finished capacity uses 0.01 t by default or 1 kg at a native kg limit. Apply this at
 * decision and presentation boundaries after adding the raw contributions.
 * Preserve original input and verifier-specific mass calculations separately.
 *
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */

declare const hundredths: unique symbol;
export type TonnageHundredths = number & { readonly [hundredths]: true };
export type MassPrecision = 'ton-hundredths' | 'kilogram';

const UNITS_PER_TON = 100;
const KILOGRAMS_PER_TON = 1000;
export const TONNAGE_INCREMENT = 1 / UNITS_PER_TON;
export const KILOGRAM_INCREMENT_TONS = 1 / KILOGRAMS_PER_TON;

/** A short sum can miss an exact boundary by several binary64 units.
 * Cap the correction at 0.01 gram even at the scale of a capital ship. */
export function atTonnageBoundary(tons: number, boundary: number): boolean {
  return (
    Math.abs(tons - boundary) <=
    Math.min(1e-8, Math.abs(tons) * Number.EPSILON * 16)
  );
}

/** Nearest measured unit, with decimal ties rounded away from zero. */
function measuredUnits(tons: number, scale: number): number | undefined {
  if (!Number.isFinite(tons)) return undefined;
  const scaled = Math.abs(tons) * scale;
  // Only snap at a midpoint (e.g. 100 × 0.1 plus 0.005).
  const midpoint = (Math.floor(scaled) + 0.5) / scale;
  const magnitude = atTonnageBoundary(Math.abs(tons), midpoint)
    ? Math.ceil(scaled)
    : Math.round(scaled);
  if (!Number.isSafeInteger(magnitude)) return undefined;
  return magnitude === 0 ? 0 : tons < 0 ? -magnitude : magnitude;
}

export function toTonnageHundredths(
  tons: number,
): TonnageHundredths | undefined {
  return measuredUnits(tons, UNITS_PER_TON) as TonnageHundredths | undefined;
}

function unitsPerTon(precision: MassPrecision): number {
  return precision === 'kilogram' ? KILOGRAMS_PER_TON : UNITS_PER_TON;
}

export function roundTonnage(
  tons: number,
  precision: MassPrecision = 'ton-hundredths',
): number {
  const scale = unitsPerTon(precision);
  const units = measuredUnits(tons, scale);
  return units === undefined ? NaN : units / scale;
}

/** Compare the two values that are displayed, before computing the balance. */
export function tonnageDifference(
  left: number,
  right: number,
  precision: MassPrecision = 'ton-hundredths',
): number {
  const scale = unitsPerTon(precision);
  const a = measuredUnits(left, scale);
  const b = measuredUnits(right, scale);
  if (a === undefined || b === undefined) return NaN;
  const difference = a - b;
  return Number.isSafeInteger(difference) ? difference / scale : NaN;
}

/** Unitless text for existing UI and diagnostic formats. */
export function formatTonnage(
  tons: number,
  minimumFractionDigits: 0 | 1 | 2 = 0,
): string {
  const rounded = roundTonnage(tons);
  if (!Number.isFinite(rounded)) return '—';
  if (minimumFractionDigits === 2) return rounded.toFixed(2);
  if (minimumFractionDigits === 1 && Number.isInteger(rounded))
    return rounded.toFixed(1);
  return String(rounded);
}
