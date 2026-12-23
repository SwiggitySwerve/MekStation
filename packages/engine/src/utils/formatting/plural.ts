/**
 * Count followed by the noun, singular only when the count is exactly 1.
 * The plural form defaults to the noun plus `s`; pass irregular forms such
 * as `'hexes'` explicitly.
 */
export function plural(
  count: number,
  noun: string,
  pluralNoun: string = `${noun}s`,
): string {
  return `${count} ${count === 1 ? noun : pluralNoun}`;
}
