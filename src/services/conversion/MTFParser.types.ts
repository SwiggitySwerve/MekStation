/**
 * MTF Parser - Shared Leaf Module
 *
 * Leaf module that hosts the low-level `parseField` primitive consumed by
 * both `MTFParser.components.ts` and `MTFParserHelpers.ts`. Previously
 * `MTFParser.components.ts` imported `parseField` from
 * `MTFParserHelpers.ts`, which re-exported the components from
 * `MTFParser.components.ts` — a 2-way cycle.
 *
 * This file must not import from `./MTFParser.components` or
 * `./MTFParserHelpers` — it is a leaf.
 */

/**
 * Parse a field by its case-insensitive name from a list of MTF lines.
 *
 * Matches the `^<fieldName>:(.*)$` pattern and returns the trimmed value,
 * or `undefined` if the field is absent.
 */
export function parseField(
  lines: string[],
  fieldName: string,
): string | undefined {
  const pattern = new RegExp(`^${fieldName}:(.*)$`, 'i');
  for (const line of lines) {
    const match = line.match(pattern);
    if (match) {
      return match[1].trim();
    }
  }
  return undefined;
}

/** A numeric MTF field with no integer value. The pinned loader refuses the
 * file (Integer.parseInt throws in getEntity; MtfFile.java:633-636). */
export class MtfNumberFormatError extends Error {}

/**
 * Integer value of a numeric MTF field. Keeps parseInt's reading of every
 * value that has a leading integer; a value without one is refused rather
 * than passed on as NaN.
 */
export function parseMtfInteger(value: string, field: string): number {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed))
    throw new MtfNumberFormatError(`${field}: '${value}' is not a number`);
  return parsed;
}
