/** What a sheet prints for a BV it does not have; the capital sheet's existing text. */
export const BATTLE_VALUE_UNAVAILABLE_TEXT = 'unavailable';

/** Printed BV: an absent BV is unavailable, never 0; a computed 0 prints 0. */
export function formatSheetBattleValue(
  battleValue: number | undefined,
): string {
  return battleValue === undefined
    ? BATTLE_VALUE_UNAVAILABLE_TEXT
    : battleValue.toLocaleString();
}
