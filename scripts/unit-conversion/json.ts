/**
 * The one JSON reader and writer of the unit converters.
 *
 * JavaScript has one number type, so `35` and `35.0` look the same to it. The
 * catalog keeps them apart: a field that Python held as a float is written with
 * a decimal point. A converter therefore wraps such a value in `Float`; the
 * writer refuses a bare fraction, so a forgotten wrapper is an error and not a
 * silent difference.
 */

/** A number that is written with a decimal point, for example `35.0`. */
export class Float {
  constructor(readonly value: number) {}
}

export type JsonValue =
  | null
  | boolean
  | string
  | number
  | Float
  | readonly JsonValue[]
  | JsonObject
  | ReadonlyMap<string, JsonValue>;

/** `undefined` means "leave this key out", like an unset optional field. */
export interface JsonObject {
  readonly [key: string]: JsonValue | undefined;
}

export interface JsonFormat {
  /** Spaces per level; without it everything is on one line. */
  readonly indent?: number;
  readonly sortKeys?: boolean;
  /** Escape every character outside printable ASCII. */
  readonly ascii?: boolean;
}

export function isJsonArray(
  value: JsonValue | undefined,
): value is readonly JsonValue[] {
  return Array.isArray(value);
}

/** The key/value pairs of an object or Map, without unset fields; undefined for any other value. */
export function jsonEntries(
  value: JsonValue | undefined,
): readonly (readonly [string, JsonValue])[] | undefined {
  if (value instanceof Map) return [...value];
  if (
    typeof value !== 'object' ||
    value === null ||
    value instanceof Float ||
    Array.isArray(value)
  )
    return undefined;
  const entries: [string, JsonValue][] = [];
  for (const [key, item] of Object.entries(value as JsonObject)) {
    // JavaScript moves keys like "12" to the front of an object.
    if (/^(0|[1-9]\d*)$/.test(key))
      throw new Error(`Use a Map for the number-like key ${key}`);
    if (item !== undefined) entries.push([key, item]);
  }
  return entries;
}

/** Orders text by code point, as Python does; plain `<` orders by UTF-16 unit. */
export function compareText(left: string, right: string): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (left[index] === right[index]) continue;
    return (left.codePointAt(index) ?? 0) - (right.codePointAt(index) ?? 0);
  }
  return left.length - right.length;
}

/** Python's `repr(float)`: shortest digits, exponent form below 1e-4 and from 1e16. */
export function floatText(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value < 0 ? '-inf' : 'inf';
  if (Object.is(value, -0)) return '-0.0';
  const [digits = '', power = '0'] = value.toExponential().split('e');
  const exponent = Number(power);
  if (value === 0 || (exponent >= -4 && exponent < 16)) {
    const plain = String(value);
    if (!plain.includes('e')) return plain.includes('.') ? plain : `${plain}.0`;
  }
  const size = String(Math.abs(exponent)).padStart(2, '0');
  return `${digits}e${exponent < 0 ? '-' : '+'}${size}`;
}

function numberText(value: number): string {
  if (!Number.isSafeInteger(value))
    throw new Error(`Wrap the number ${value} in Float, or it is out of range`);
  return String(value);
}

function stringText(value: string, ascii: boolean): string {
  const text = JSON.stringify(value);
  if (!ascii) return text;
  return text.replace(
    /[^ -~]/g,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Writes what Python's `json.dumps` writes for the same value and options. */
export function writeJson(value: JsonValue, format: JsonFormat = {}): string {
  const { indent, sortKeys = false, ascii = false } = format;

  function container(
    [open, close]: readonly [string, string],
    items: readonly string[],
    depth: number,
  ): string {
    if (items.length === 0) return open + close;
    if (indent === undefined) return open + items.join(', ') + close;
    const pad = `\n${' '.repeat(indent * (depth + 1))}`;
    const end = `\n${' '.repeat(indent * depth)}`;
    return open + pad + items.join(`,${pad}`) + end + close;
  }

  function write(item: JsonValue, depth: number): string {
    if (item === null || typeof item === 'boolean') return String(item);
    if (typeof item === 'string') return stringText(item, ascii);
    if (typeof item === 'number') return numberText(item);
    if (item instanceof Float) {
      if (!Number.isFinite(item.value))
        throw new Error(`JSON has no ${item.value}`);
      return floatText(item.value);
    }
    if (isJsonArray(item)) {
      const items = item.map((entry) => write(entry, depth + 1));
      return container(['[', ']'], items, depth);
    }
    const entries = [...(jsonEntries(item) ?? [])];
    if (sortKeys) entries.sort(([left], [right]) => compareText(left, right));
    const items = entries.map(
      ([key, entry]) => `${stringText(key, ascii)}: ${write(entry, depth + 1)}`,
    );
    return container(['{', '}'], items, depth);
  }

  return write(value, 0);
}

/** `JSON.parse` with the source text of each value (Node 21 and later). */
const parseWithSource: (
  text: string,
  reviver: (
    key: string,
    value: unknown,
    context?: { readonly source?: string },
  ) => unknown,
) => unknown = JSON.parse;

/** Reads JSON and keeps `35.0` apart from `35`, so that it can be written back unchanged. */
export function parseJson(text: string): JsonValue {
  const value = parseWithSource(text, (_key, item, context) =>
    typeof item === 'number' && /[.eE]/.test(context?.source ?? '')
      ? new Float(item)
      : item,
  );
  return value as JsonValue;
}

/** The number in a JSON value, whether or not it was written with a decimal point. */
export function jsonNumber(value: JsonValue | undefined): number | undefined {
  if (typeof value === 'number') return value;
  return value instanceof Float ? value.value : undefined;
}
