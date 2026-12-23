/**
 * The expected values were printed by Python 3.
 */
import { Float, floatText, parseJson, writeJson } from '../json';
import {
  parseFloatText,
  parseIntText,
  repr,
  roundHalfEven,
  splitLines,
  strip,
  truncate,
} from '../python-values';

describe('JSON text', () => {
  it.each([
    [35, '35.0'],
    [0, '0.0'],
    [-0, '-0.0'],
    [0.1, '0.1'],
    [0.0001, '0.0001'],
    [0.00001, '1e-05'],
    [1e15, '1000000000000000.0'],
    [1e16, '1e+16'],
    [1.5e300, '1.5e+300'],
    [5e-324, '5e-324'],
  ])('writes the float %d as %s', (value, text) => {
    expect(floatText(value)).toBe(text);
  });

  it('keeps 35 and 35.0 apart from reading to writing', () => {
    const text = '{\n  "a": 35,\n  "b": 35.0,\n  "c": [],\n  "d": {}\n}';
    expect(writeJson(parseJson(text), { indent: 2 })).toBe(text);
  });

  it('refuses a fraction without its Float wrapper, and values JSON has not', () => {
    expect(() => writeJson(0.5)).toThrow('Wrap the number 0.5');
    expect(() => writeJson(2 ** 53)).toThrow('out of range');
    expect(() => writeJson(new Float(Number.NaN))).toThrow('JSON has no NaN');
    expect(() => writeJson({ 12: 'x' })).toThrow('Use a Map');
  });

  it('sorts keys by code point and leaves out unset fields', () => {
    const value = { '\u{1F600}': 1, '\uFF5E': 2, b: undefined, a: 'é' };
    expect(writeJson(value, { sortKeys: true })).toBe(
      '{"a": "é", "\uFF5E": 2, "\u{1F600}": 1}',
    );
    expect(writeJson('é\u{1F600}\x7f', { ascii: true })).toBe(
      String.raw`"\u00e9\ud83d\ude00\u007f"`,
    );
  });
});

describe('Python text rules', () => {
  it('strips and splits at the characters Python does', () => {
    expect(strip('\x1c\x85 a\u3000')).toBe('a');
    expect(strip('\uFEFFa')).toBe('\uFEFFa');
    expect(splitLines('a\r\nb\x0bc\x85d\u2028\n')).toStrictEqual([
      'a',
      'b',
      'c',
      'd',
      '',
    ]);
    expect(splitLines('')).toStrictEqual([]);
  });

  it.each([
    [' 1_000.5 ', 1000.5],
    ['+4', 4],
    ['.5', 0.5],
    ['5.', 5],
    ['1e3', 1000],
    ['-inf', -Infinity],
    ['Infinity', Infinity],
    ['NaN', Number.NaN],
    ['', undefined],
    ['1__0', undefined],
    ['0x10', undefined],
    ['1,5', undefined],
  ])('reads the float %j', (text, value) => {
    expect(parseFloatText(text)).toBe(value);
  });

  it.each([
    ['1_0', 10],
    ['-0', 0],
    ['+7', 7],
    ['1.0', undefined],
    ['', undefined],
  ])('reads the integer %j', (text, value) => {
    expect(parseIntText(text)).toBe(value);
  });

  it('fails loudly on digits it does not know', () => {
    expect(() => parseIntText('٣')).toThrow('not supported');
  });

  it.each([
    [0.5, 0, 0],
    [1.5, 0, 2],
    [2.5, 0, 2],
    [2.675, 2, 2.67],
    [0.125, 2, 0.12],
    [-2.5, 0, -2],
    [1234.567, 1, 1234.6],
  ])('rounds %d to %d digits', (value, digits, expected) => {
    expect(roundHalfEven(value, digits)).toBe(expected);
  });

  it('cuts towards zero', () => {
    expect(truncate(-0.5)).toBe(0);
    expect(truncate(-1.9)).toBe(-1);
    expect(() => truncate(Number.NaN)).toThrow('cannot convert float NaN');
  });

  it('quotes values like Python', () => {
    const value = ["it's", 'a"b\'', '\n\x01\xa0', true, null, new Float(2)];
    expect(repr(value)).toBe(
      String.raw`["it's", 'a"b\'', '\n\x01\xa0', True, None, 2.0]`,
    );
    expect(repr({ a: 1, b: [] })).toBe("{'a': 1, 'b': []}");
  });
});
