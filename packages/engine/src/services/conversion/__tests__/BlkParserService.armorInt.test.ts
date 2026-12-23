/**
 * BLK armor reads as pinned MegaMek 48fcb2f64 BuildingBlock.getDataAsInt
 * (BuildingBlock.java:245-291) over readInputStream's lines (:99-121): lines
 * split on \r\n, \r or \n and trimmed as String.trim does, every line that is
 * not String.isBlank is a slot, commas are removed, Integer.parseInt reads it,
 * and a token it refuses shifts later values up and zeroes the first slot.
 * Observations: BlkArmorInt.pinned-cases.json.
 */
import { BlkParserService } from '../BlkParserService';
import {
  BLK_ARMOR_CASES,
  blkArmorCaseText,
  blkInfantryArmorText,
} from './BlkArmorInt.test-helpers';

const parser = new BlkParserService();

function parse(family: string, lines: readonly string[] | null) {
  const result = parser.parse(blkArmorCaseText(family, lines));
  if (!result.success) throw new Error(result.error.errors.join('; '));
  return result.data;
}

/** File line number of the armor block's first value in a family's case text. */
function firstArmorLine(family: string): number {
  const lines = blkArmorCaseText(family, ['0']).split('\n');
  return lines.indexOf('<armor>') + 2;
}

describe('BLK armor block', () => {
  it.each(
    BLK_ARMOR_CASES.filter((c) => c.javaArmor !== null).map(
      (c) => [`${c.family} ${c.case}`, c] as const,
    ),
  )('reads %s as pinned MegaMek does', (_, c) => {
    expect(parse(c.family, c.lines).document.armor).toEqual(c.javaArmor);
  });

  it('keeps an absent block empty for the handlers to judge', () => {
    for (const c of BLK_ARMOR_CASES.filter((row) => row.lines === null)) {
      expect(c.javaOutcome).toBe('REFUSED');
      expect(parse(c.family, c.lines).document.armor).toEqual([]);
    }
  });

  it('names the file line, value and field of each token MegaMek cannot read', () => {
    const tank = firstArmorLine('tank');
    expect(parse('tank', ['11', 'abc', '13', '14', '15']).warnings).toEqual([
      `line ${tank + 1} "abc": armor is not an integer; MegaMek skips the line, moves later values up and zeroes the first value if one was read before it, reading [0, 13, 14, 15, 0]`,
    ]);
    const asf = firstArmorLine('asf');
    expect(
      parse('asf', ['abc', '12', '', 'xyz', '14']).warnings.map(
        (warning) => warning.split(';')[0],
      ),
    ).toEqual([
      `line ${asf} "abc": armor is not an integer`,
      `line ${asf + 3} "xyz": armor is not an integer`,
    ]);
  });

  it('counts a comment line and a lone carriage return as file lines', () => {
    const tank = firstArmorLine('tank');
    expect(
      parse('tank', ['11', '# note', '12\r13', 'abc', '15']).warnings.map(
        (warning) => warning.split(';')[0],
      ),
    ).toEqual([`line ${tank + 4} "abc": armor is not an integer`]);
  });

  it('shows invisible characters in the refused value', () => {
    const tank = firstArmorLine('tank');
    expect(
      parse('tank', [
        '\ufeff11',
        '12\u00a0',
        '\u00a0',
        '14\u3000',
        '15',
      ]).warnings.map((warning) => warning.split(':')[0]),
    ).toEqual([
      `line ${tank} "\\ufeff11"`,
      `line ${tank + 1} "12\\u00a0"`,
      `line ${tank + 2} "\\u00a0"`,
      `line ${tank + 3} "14\\u3000"`,
    ]);
  });

  it('shows control characters that JSON quoting leaves raw', () => {
    const tank = firstArmorLine('tank');
    expect(
      parse('tank', ['11', '12\u0085', '13\u007f', '14', '15']).warnings.map(
        (warning) => warning.split(':')[0],
      ),
    ).toEqual([`line ${tank + 1} "12\\u0085"`, `line ${tank + 2} "13\\u007f"`]);
  });

  it('says MegaMek ignores an infantry armor block', () => {
    const text = blkInfantryArmorText(['abc', '12']);
    const result = parser.parse(text);
    if (!result.success) throw new Error(result.error.errors.join('; '));
    expect(
      result.data.warnings.filter((warning) => warning.includes('"abc"')),
    ).toEqual([
      `line ${text.split('\n').indexOf('abc') + 1} "abc": armor is not an integer; MegaMek never reads an infantry armor block; MekStation still skips the line, moves later values up and zeroes the first value if one was read before it, reading [12, 0]`,
    ]);
  });

  it('says an infantry value read before a refused line is zeroed', () => {
    const text = blkInfantryArmorText(['12', 'abc', '13']);
    const result = parser.parse(text);
    if (!result.success) throw new Error(result.error.errors.join('; '));
    expect(
      result.data.warnings.filter((warning) => warning.includes('"abc"')),
    ).toEqual([
      `line ${text.split('\n').indexOf('abc') + 1} "abc": armor is not an integer; MegaMek never reads an infantry armor block; MekStation still skips the line, moves later values up and zeroes the first value if one was read before it, reading [0, 13, 0]`,
    ]);
  });

  it('lists negative armor for importers that refuse it, by line', () => {
    const tank = firstArmorLine('tank');
    const data = parse('tank', ['11', '-12', '13', '-0', '15']);
    expect(data.warnings).toEqual([]);
    expect(data.armorBelowZero).toEqual([
      `line ${tank + 1} "-12": MegaMek loads negative armor; MekStation refuses armor below 0`,
    ]);
    expect(parse('tank', ['11', '12', '13', '14', '15'])).not.toHaveProperty(
      'armorBelowZero',
    );
  });

  it.each([
    'base',
    'empty_mid',
    'ws_mid',
    'plus_mid',
    'minus_mid',
    'comma_mid',
    'fullwidth_mid',
    'arabic_indic_mid',
    'ctrl_lead_mid',
    'ctrl_trail_mid',
    'ctrl_line_mid',
    'idsp_line_mid',
    'lone_cr_mid',
    'fs_line_mid',
    'idsp_fs_us_line_mid',
    'comment_ws_mid',
  ])('adds no warning for %s', (name) => {
    const c = BLK_ARMOR_CASES.find(
      (row) => row.family === 'tank' && row.case === name,
    );
    if (!c) throw new Error(`Missing case ${name}`);
    expect(parse(c.family, c.lines).warnings).toEqual([]);
  });

  it('reads negative zero as zero', () => {
    expect(Object.is(parse('ba', ['-0']).document.armor[0], 0)).toBe(true);
  });
});
