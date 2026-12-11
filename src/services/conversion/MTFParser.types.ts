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
  return parseRawField(lines, fieldName)?.trim();
}

/**
 * The value after `<fieldName>:` as the pinned loader keeps it: the line is
 * trimmed (MtfFile.java:737), the value is not. For fields Java reads with
 * `substring` alone, such as `mass:` (MtfFile.java:363).
 */
export function parseRawField(
  lines: string[],
  fieldName: string,
): string | undefined {
  const pattern = new RegExp(`^${fieldName}:(.*)$`, 'i');
  for (const line of lines) {
    const match = line.match(pattern);
    if (match) {
      return match[1].trimEnd();
    }
  }
  return undefined;
}

/** A numeric MTF field the pinned loader cannot read. MegaMek refuses the
 * file: the throw ends getEntity (MtfFile.java:633-636) or the constructor
 * (MtfFile.java:234-243). */
export class MtfNumberFormatError extends Error {}

/** Java `Integer.parseInt`: an optional sign, then ASCII digits. */
const JAVA_INT = /^[+-]?[0-9]+$/;

/**
 * The value of a line the pinned loader dereferences, such as `mass:`
 * (MtfFile.java:363): a missing line (`undefined`) refuses the file, as Java's
 * NullPointerException does. A field Java defaults does not call this.
 */
export function requireMtfField(
  value: string | undefined,
  field: string,
): string {
  if (value === undefined) throw new MtfNumberFormatError(`${field}: missing`);
  return value;
}

/**
 * Integer value of a numeric MTF field, read as pinned `Integer.parseInt`
 * reads it: a prefix (`12abc`), an empty value, a space, a decimal or a value
 * outside int range is refused, and so is a missing line (`requireMtfField`).
 * `digits` is the part Java parses when that is not the whole value; the
 * message shows `value`.
 */
export function parseMtfInteger(
  value: string | undefined,
  field: string,
  digits = requireMtfField(value, field),
): number {
  const parsed = JAVA_INT.test(digits) ? Number(digits) : NaN;
  if (!(parsed >= -2147483648 && parsed <= 2147483647))
    throw new MtfNumberFormatError(`${field}: '${value}' is not a number`);
  return parsed;
}
