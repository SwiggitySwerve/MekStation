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

import { itemAt } from '@/utils/indexed';

/**
 * A line as the pinned loader reads it: `String.trim` removes every char up to
 * U+0020 from both ends of each line first (MtfFile.java:737).
 */
export function javaTrim(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text.charCodeAt(start) <= 0x20) start++;
  while (end > start && text.charCodeAt(end - 1) <= 0x20) end--;
  return text.slice(start, end);
}

/** The first `<field>:` line, numbered from 1, with its text trimmed as Java
 * trims it and the untrimmed value after the colon. */
export interface MtfLine {
  readonly number: number;
  readonly text: string;
  readonly value: string;
}

/** The first line whose trimmed text starts with `<fieldName>:`, any case. */
export function findMtfLine(
  lines: string[],
  fieldName: string,
): MtfLine | undefined {
  const pattern = new RegExp(`^${fieldName}:(.*)$`, 'i');
  for (const [index, line] of lines.entries()) {
    const text = javaTrim(line);
    const match = text.match(pattern);
    if (match) return { number: index + 1, text, value: itemAt(match, 1) };
  }
  return undefined;
}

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
  return findMtfLine(lines, fieldName)?.value;
}

/** A numeric MTF field the pinned loader cannot read. MegaMek refuses the
 * file: the throw ends getEntity (MtfFile.java:633-636) or the constructor
 * (MtfFile.java:234-243). */
export class MtfNumberFormatError extends Error {}

/** Java `Integer.parseInt`: an optional sign, then ASCII digits. */
const JAVA_INT = /^[+-]?[0-9]+$/;

/**
 * A line the pinned loader dereferences, such as `mass:` (MtfFile.java:363):
 * a missing line refuses the file, as Java's NullPointerException does. A
 * field Java defaults does not call this.
 */
export function requireMtfLine(
  line: MtfLine | undefined,
  field: string,
): MtfLine {
  if (line === undefined)
    throw new MtfNumberFormatError(
      `no "${field}:" line (${field} is required)`,
    );
  return line;
}

/**
 * Integer value of a numeric MTF field, read as pinned `Integer.parseInt`
 * reads it: a prefix (`12abc`), an empty value, a space, a decimal or a value
 * outside int range is refused, and so is a missing line (`requireMtfLine`).
 * `digits` is the part of the line Java parses when that is not the whole
 * value, and `rule` says what that part must be.
 */
export function parseMtfInteger(
  line: MtfLine | undefined,
  field: string,
  digits?: string,
  rule = `${field} must be a whole number`,
): number {
  const found = requireMtfLine(line, field);
  const text = digits ?? found.value;
  const parsed = JAVA_INT.test(text) ? Number(text) : NaN;
  if (parsed >= -2147483648 && parsed <= 2147483647) return parsed;
  throw mtfLineError(
    found,
    Number.isNaN(parsed)
      ? rule
      : `${field} must be between -2147483648 and 2147483647`,
  );
}

/** The refusal for a line the pinned loader cannot read: its number, its
 * text and the rule it breaks. */
export function mtfLineError(
  line: MtfLine,
  rule: string,
): MtfNumberFormatError {
  return new MtfNumberFormatError(
    `line ${line.number} ${JSON.stringify(line.text)}: ${rule}`,
  );
}
