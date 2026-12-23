import type { JsonValue } from '../unit-conversion/json';

/**
 * Checks the construction captures of the reference exporter: the recorded
 * weight terms must add up to the recorded total, and an unsupported quantity is
 * never a pass. Port of `java_construction_terms.py`.
 */
import { compareText, Float, jsonNumber } from '../unit-conversion/json';
import { repr } from '../unit-conversion/python-values';
import {
  CheckError,
  asObject,
  field,
  isClose,
  numberOf,
  truthy,
  typeName,
} from './python-checks';

const ABSOLUTE_TOLERANCE = 1e-9;
const RELATIVE_TOLERANCE = 1e-12;

/** True for an int or a float that is finite; a boolean or a text is not a number. */
function isFiniteNumber(value: JsonValue | undefined): boolean {
  return Number.isFinite(jsonNumber(value));
}

/** Python's `value.items()`, `.get` or `.values()`: only an object has them. */
function objectWith(value: JsonValue | undefined, member: string) {
  if (typeName(value) !== 'dict')
    throw new CheckError(
      `'${typeName(value)}' object has no attribute '${member}'`,
    );
  return asObject(value);
}

/** The keys that Python's `for key in terms` walks; a number or `null` cannot be walked. */
function keysOf(terms: JsonValue): string[] {
  const name = typeName(terms);
  if (name !== 'dict' && name !== 'str' && name !== 'list')
    throw new CheckError(`'${name}' object is not iterable`);
  return Object.keys(objectWith(terms, 'values'));
}

/** `TestInfantry.getWeightExact`: a mounted unit has only mount terms; otherwise trooper.base leads. */
function checkInfantryBase(keys: readonly string[]): void {
  const kinds = new Set(keys.map((key) => key.split('.')[0] ?? ''));
  const only = (...allowed: string[]) =>
    [...kinds].every((kind) => allowed.includes(kind));
  const mounted = keys.includes('mount.weight') && only('mount') && kinds.size;
  const onFoot =
    keys.includes('trooper.base') && only('trooper', 'fieldWeapon', 'ammo');
  if (!mounted && !onFoot)
    throw new CheckError(
      `infantry weight terms need exactly one base: ${[...keys].sort(compareText).join(', ')}`,
    );
}

function checkRow(row: JsonValue): void {
  if (
    field(row, 'status') !== 'loaded' ||
    asObject(row).stageFailure !== undefined
  )
    throw new CheckError('load/stage failure');
  const construction = field(row, 'construction');
  const quantities = objectWith(construction, 'get').verifierQuantities;
  const listed =
    quantities === undefined ? {} : objectWith(quantities, 'items');
  for (const [key, quantity] of Object.entries(listed)) {
    const { unit, value } = objectWith(quantity, 'get');
    if (!truthy(unit) || !isFiniteNumber(value))
      throw new CheckError(`${key}: ${repr(quantity)}`);
  }
  const result = field(construction, 'reconstruction');
  const unavailable = asObject(construction).weightTermsStatus;
  if (unavailable !== undefined && truthy(unavailable))
    throw new CheckError(
      typeof unavailable === 'string' ? unavailable : repr(unavailable),
    );
  const terms = field(construction, 'weightTerms');
  if (String(field(row, 'path')).startsWith('infantry/'))
    checkInfantryBase(keysOf(terms));
  const values = Object.values(objectWith(terms, 'values'));
  const total = field(construction, 'weightTotal');
  const recorded = field(construction, 'weightRemainder');
  if (
    values.length === 0 ||
    [...values, total, recorded].some((value) => !isFiniteNumber(value))
  )
    throw new CheckError('empty/nonfinite construction weights');
  const sum = values.reduce<number>((all, value) => all + numberOf(value), 0);
  const tolerance = (name: string) => {
    const value = field(result, name);
    return value instanceof Float || typeof value === 'number'
      ? numberOf(value)
      : undefined;
  };
  if (
    objectWith(result, 'get').ok !== true ||
    tolerance('absoluteTolerance') !== ABSOLUTE_TOLERANCE ||
    tolerance('relativeTolerance') !== RELATIVE_TOLERANCE ||
    !isClose(numberOf(total), sum) ||
    !isClose(numberOf(total) - sum, numberOf(recorded))
  )
    throw new CheckError('construction reconstruction mismatch');
}

/** One entry for each row whose construction capture cannot be trusted. */
export function constructionErrors(
  rows: readonly JsonValue[],
): { path: JsonValue; reason: string }[] {
  return rows.flatMap((row) => {
    try {
      checkRow(row);
      return [];
    } catch (error) {
      if (!(error instanceof CheckError)) throw error;
      return [{ path: field(row, 'path'), reason: error.message }];
    }
  });
}
