/**
 * MekStation's construction precision is 0.01 t (10 kg). Apply this at
 * decision and presentation boundaries after adding the raw contributions.
 * Preserve original input and verifier-specific mass calculations separately.
 *
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */

declare const hundredths: unique symbol;
export type TonnageHundredths = number & { readonly [hundredths]: true };

const UNITS_PER_TON = 100;
export const TONNAGE_INCREMENT = 1 / UNITS_PER_TON;

/** A short sum can miss an exact boundary by several binary64 units.
 * Cap the correction at 0.01 gram even at the scale of a capital ship. */
export function atTonnageBoundary(tons: number, boundary: number): boolean {
  return (
    Math.abs(tons - boundary) <=
    Math.min(1e-8, Math.abs(tons) * Number.EPSILON * 16)
  );
}

/** Nearest hundredth, with decimal ties rounded away from zero. */
export function toTonnageHundredths(
  tons: number,
): TonnageHundredths | undefined {
  if (!Number.isFinite(tons)) return undefined;
  const scaled = Math.abs(tons) * UNITS_PER_TON;
  // Only snap at a midpoint (e.g. 100 × 0.1 plus 0.005).
  const midpoint = (Math.floor(scaled) + 0.5) / UNITS_PER_TON;
  const magnitude = atTonnageBoundary(Math.abs(tons), midpoint)
    ? Math.ceil(scaled)
    : Math.round(scaled);
  if (!Number.isSafeInteger(magnitude)) return undefined;
  return (
    magnitude === 0 ? 0 : tons < 0 ? -magnitude : magnitude
  ) as TonnageHundredths;
}

export function roundTonnage(tons: number): number {
  const units = toTonnageHundredths(tons);
  return units === undefined ? NaN : units / UNITS_PER_TON;
}

/** Compare the two values that are displayed, before computing the balance. */
export function tonnageDifference(left: number, right: number): number {
  const a = toTonnageHundredths(left);
  const b = toTonnageHundredths(right);
  if (a === undefined || b === undefined) return NaN;
  const difference = a - b;
  return Number.isSafeInteger(difference) ? difference / UNITS_PER_TON : NaN;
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
