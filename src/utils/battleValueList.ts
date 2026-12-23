/**
 * How unit lists filter and sort on Battle Value. A value that is still
 * loading or cannot be calculated is unknown, never zero.
 */
import { toKnownNonNegativeStat } from '@/types/unit/UnitReference';

/** True when no bound is set, or a known value lies within the set bounds. */
export function battleValueInRange(
  bv: number | undefined,
  min: number | null,
  max: number | null,
): boolean {
  if (min === null && max === null) return true;
  const known = toKnownNonNegativeStat(bv);
  return (
    known !== null &&
    (min === null || known >= min) &&
    (max === null || known <= max)
  );
}

/** Sort comparator: unknown values come last in both directions. */
export function compareBattleValues(
  a: number | undefined,
  b: number | undefined,
  direction: 'asc' | 'desc',
): number {
  const left = toKnownNonNegativeStat(a);
  const right = toKnownNonNegativeStat(b);
  if (left === null || right === null) {
    return Number(left === null) - Number(right === null);
  }
  return direction === 'asc' ? left - right : right - left;
}
