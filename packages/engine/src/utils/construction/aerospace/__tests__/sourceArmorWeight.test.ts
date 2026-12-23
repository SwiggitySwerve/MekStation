/**
 * Pure unit tests for the single-owner strict paid armor weight parser
 * (`sourceArmorWeight.ts`), zero service-layer imports.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BuildingBlock.java:342-372,496-500`
 * - `Entity.java:17131-17137`
 */
import {
  parseStrictArmorWeightLines,
  parseStrictArmorWeightToken,
  validateStrictArmorWeightNumber,
} from '../sourceArmorWeight';

describe('validateStrictArmorWeightNumber', () => {
  it('accepts finite non-negative numbers and normalizes -0 to +0', () => {
    const zero = validateStrictArmorWeightNumber(0);
    expect(zero).toEqual({ ok: true, value: 0 });
    expect(zero.ok && Object.is(zero.value, 0)).toBe(true);

    const negZero = validateStrictArmorWeightNumber(-0);
    expect(negZero).toEqual({ ok: true, value: 0 });
    expect(negZero.ok && Object.is(negZero.value, 0)).toBe(true);

    expect(validateStrictArmorWeightNumber(0.5)).toEqual({
      ok: true,
      value: 0.5,
    });
    expect(validateStrictArmorWeightNumber(18.5)).toEqual({
      ok: true,
      value: 18.5,
    });
  });

  it.each([
    -0.5,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    '18.5',
    null,
    undefined,
    {},
  ])('rejects invalid numeric value %p', (bad) => {
    expect(validateStrictArmorWeightNumber(bad)).toEqual({
      ok: false,
      raw: String(bad),
    });
  });
});

describe('parseStrictArmorWeightToken', () => {
  it.each([
    ['0', 0],
    ['0.0', 0],
    ['-0', 0],
    ['-0.0', 0],
    ['+0', 0],
    ['+18.5', 18.5],
    ['18.5', 18.5],
    ['.5', 0.5],
    ['18.', 18],
    ['1.5e1', 15],
    ['150E-1', 15],
  ] as const)('parses strict decimal token %j as %s', (raw, expected) => {
    const res = parseStrictArmorWeightToken(raw);
    expect(res).toEqual({ ok: true, value: expected });
    expect(res.ok && Object.is(res.value, expected)).toBe(true);
  });

  it.each([
    '',
    ' ',
    ' 18.5',
    '18.5 ',
    '\u00a018.5',
    '0x10',
    '0b10',
    '0o10',
    '1_000',
    '18.5 20',
    '18.5d',
    '18.5f',
    '1e999',
    '-0.5',
    '-3',
    '-1e-5',
    'NaN',
    'Infinity',
    '-Infinity',
    'abc',
    '.',
    '+',
    '-',
  ])('rejects malformed or out-of-range token %j', (bad) => {
    expect(parseStrictArmorWeightToken(bad)).toEqual({ ok: false, raw: bad });
  });
});

describe('parseStrictArmorWeightLines', () => {
  it('distinguishes absent lines from empty, multi-line, and single-line values', () => {
    expect(parseStrictArmorWeightLines(undefined)).toEqual({
      present: false,
      ok: true,
      value: undefined,
    });
    expect(parseStrictArmorWeightLines([])).toEqual({
      present: true,
      ok: false,
      raw: '',
    });
    expect(parseStrictArmorWeightLines(['18.5', '20'])).toEqual({
      present: true,
      ok: false,
      raw: '18.5, 20',
    });
    expect(parseStrictArmorWeightLines(['0x10'])).toEqual({
      present: true,
      ok: false,
      raw: '0x10',
    });
    expect(parseStrictArmorWeightLines(['18.5'])).toEqual({
      present: true,
      ok: true,
      value: 18.5,
    });
    const zero = parseStrictArmorWeightLines(['-0']);
    expect(zero).toEqual({ present: true, ok: true, value: 0 });
    expect(zero.ok && zero.present && Object.is(zero.value, 0)).toBe(true);
  });
});
