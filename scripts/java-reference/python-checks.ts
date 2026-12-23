import type { JsonObject, JsonValue } from '../unit-conversion/json';

/**
 * Python rules that the capture checks share: key lookups, type names,
 * `math.isfinite` and `math.isclose`. Their failures carry Python's message
 * text, because `reconstruction.json` and its sibling store that text.
 */
import { Float, isJsonArray, jsonNumber } from '../unit-conversion/json';
import { repr } from '../unit-conversion/python-values';

/** A row that a check rejects. Any other error is a bug and stops the run. */
export class CheckError extends Error {
  override readonly name = 'CheckError';
}

/** The name Python gives the type of a JSON value. */
export function typeName(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return 'NoneType';
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'string') return 'str';
  if (typeof value === 'number') return 'int';
  if (value instanceof Float) return 'float';
  return isJsonArray(value) ? 'list' : 'dict';
}

/** The value as an object; a `CheckError` for anything else. */
export function asObject(value: JsonValue | undefined): JsonObject {
  const name = typeName(value);
  if (name === 'dict') return value as JsonObject;
  if (name === 'str')
    throw new CheckError("string indices must be integers, not 'str'");
  if (name === 'list')
    throw new CheckError('list indices must be integers or slices, not str');
  throw new CheckError(`'${name}' object is not subscriptable`);
}

/** Python's `value[key]`. */
export function field(value: JsonValue | undefined, key: string): JsonValue {
  const found = asObject(value)[key];
  if (found === undefined) throw new CheckError(repr(key));
  return found;
}

/** The number that Python's `math` functions read; booleans count as 0 and 1. */
export function numberOf(value: JsonValue | undefined): number {
  if (typeof value === 'boolean') return Number(value);
  const number = jsonNumber(value);
  if (number === undefined)
    throw new CheckError(`must be real number, not ${typeName(value)}`);
  return number;
}

/** Python's truth value of a JSON value. */
export function truthy(value: JsonValue | undefined): boolean {
  const name = typeName(value);
  if (name === 'NoneType') return false;
  if (name === 'list') return (value as readonly JsonValue[]).length > 0;
  if (name === 'dict') return Object.keys(value as JsonObject).length > 0;
  if (name === 'str') return value !== '';
  return numberOf(value) !== 0;
}

/** Python's `math.isclose` with a relative tolerance of 1e-12 and an absolute one of 1e-9. */
export function isClose(left: number, right: number): boolean {
  if (left === right) return true;
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  const difference = Math.abs(right - left);
  return (
    difference <= Math.abs(1e-12 * right) ||
    difference <= Math.abs(1e-12 * left) ||
    difference <= 1e-9
  );
}
