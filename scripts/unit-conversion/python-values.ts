import type { JsonValue } from './json';

/**
 * Text and number rules that Python and JavaScript do not share.
 *
 * The catalog was defined by Python code, so these functions give Python's
 * answer. Use them on source text instead of `trim`, `\s`, `split('\n')`,
 * `Number`, `parseInt` and `Math.round`.
 */
import { Float, floatText, isJsonArray, jsonEntries } from './json';

/** A source file that a converter must reject; Python's `ValueError`. Any other error is a bug here. */
export class SourceError extends Error {
  override readonly name = 'SourceError';
}

/**
 * Python's whitespace, for use inside a character class. Unlike `\s` it has
 * U+001C to U+001F and U+0085, and it does not have the byte order mark.
 */
export const SPACE =
  '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';

const OUTER_SPACE = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'g');
const LINE_END = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

export function strip(text: string): string {
  return text.replace(OUTER_SPACE, '');
}

/** Python's `str.splitlines()`: more line ends than `\n`, and no empty last line. */
export function splitLines(text: string): string[] {
  const lines = text.split(LINE_END);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** The stripped, non-empty lines of a text. */
export function filledLines(text: string): string[] {
  return splitLines(text).map(strip).filter(Boolean);
}

function refuseOtherDigits(text: string): void {
  // Python also reads digits of other scripts. No pinned source has one.
  if (/(?![0-9])\p{Nd}/u.test(text))
    throw new Error(`Digits outside ASCII are not supported: ${text}`);
}

/** Python's `float(text)`; undefined where Python raises `ValueError`. */
export function parseFloatText(raw: string): number | undefined {
  const text = strip(raw);
  refuseOtherDigits(text);
  const special = /^([+-]?)(?:(inf(?:inity)?)|nan)$/i.exec(text);
  if (special) {
    if (!special[2]) return Number.NaN;
    return special[1] === '-' ? -Infinity : Infinity;
  }
  const digits = '\\d+(?:_\\d+)*';
  const number = new RegExp(
    `^[+-]?(?:${digits}\\.?(?:${digits})?|\\.${digits})(?:[eE][+-]?${digits})?$`,
  );
  return number.test(text) ? Number(text.replaceAll('_', '')) : undefined;
}

/** Python's `int(text)`; undefined where Python raises `ValueError`. */
export function parseIntText(raw: string): number | undefined {
  const text = strip(raw);
  refuseOtherDigits(text);
  if (!/^[+-]?\d+(?:_\d+)*$/.test(text)) return undefined;
  const value = Number(text.replaceAll('_', ''));
  if (!Number.isSafeInteger(value))
    throw new Error(`Integer out of range: ${text}`);
  return value + 0;
}

/** Python's `int(number)`: cuts towards zero and never gives `-0`. */
export function truncate(value: number): number {
  if (!Number.isFinite(value)) {
    const name = Number.isNaN(value) ? 'NaN' : 'infinity';
    throw new SourceError(`cannot convert float ${name} to integer`);
  }
  return Math.trunc(value) + 0;
}

/** Python's `round(value, digits)`: exact binary value, halves to the even digit. */
export function roundHalfEven(value: number, digits = 0): number {
  if (!Number.isFinite(value)) return value;
  // 1 / 2 ** 60 divides every double with a magnitude from 2 ** -8 exactly.
  const scale = 2n ** 60n;
  const scaled = value * 2 ** 60;
  if (!Number.isInteger(scaled) || digits < 0 || digits > 15)
    throw new Error(`Cannot round ${value} to ${digits} digits`);
  const total = BigInt(scaled) * 10n ** BigInt(digits);
  const size = total < 0n ? -total : total;
  const whole = size / scale;
  const rest = (size % scale) * 2n;
  const up = rest > scale || (rest === scale && whole % 2n === 1n);
  const text = (whole + (up ? 1n : 0n)).toString().padStart(digits + 1, '0');
  const cut = text.length - digits;
  const result = Number(`${text.slice(0, cut)}.${text.slice(cut)}0`);
  return value < 0 || Object.is(value, -0) ? -result : result;
}

function stringRepr(text: string): string {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  let result = '';
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (character === quote || character === '\\') result += `\\${character}`;
    else if (character === '\n') result += '\\n';
    else if (character === '\r') result += '\\r';
    else if (character === '\t') result += '\\t';
    else if (character === ' ' || !/[\p{C}\p{Z}]/u.test(character))
      result += character;
    else if (code <= 0xff) result += `\\x${code.toString(16).padStart(2, '0')}`;
    else if (code <= 0xffff)
      result += `\\u${code.toString(16).padStart(4, '0')}`;
    else result += `\\U${code.toString(16).padStart(8, '0')}`;
  }
  return quote + result + quote;
}

/** Python's `repr(value)`, which its error messages quote. */
export function repr(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'string') return stringRepr(value);
  if (typeof value === 'number') return String(value);
  if (value instanceof Float) return floatText(value.value);
  if (isJsonArray(value)) return `[${value.map(repr).join(', ')}]`;
  const entries = jsonEntries(value) ?? [];
  return `{${entries.map(([key, item]) => `${stringRepr(key)}: ${repr(item)}`).join(', ')}}`;
}
