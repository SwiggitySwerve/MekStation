/** Critical slot entry parsing. */

/**
 * Parse a pipe-separated critical slot entry into individual item names.
 *
 * MegaMek's MTF format for superheavy mechs uses pipe notation to represent
 * two items paired in one double-slot, e.g., "IS Gauss Ammo|IS Gauss Ammo".
 * This function splits on `|` and returns both names.
 *
 * For non-pipe entries, returns a single-element array.
 */
export function parsePipeSeparatedCritEntry(
  entry: string,
): readonly [string] | readonly [string, string] {
  const [first, second] = entry.split('|');
  if (first !== undefined && second !== undefined) {
    return [first.trim(), second.trim()] as const;
  }
  return [entry] as const;
}
