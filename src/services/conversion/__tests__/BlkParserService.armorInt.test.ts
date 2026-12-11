/**
 * BLK armor reads as pinned MegaMek 48fcb2f64 BuildingBlock.getDataAsInt
 * (BuildingBlock.java:245-291): every non-blank line is a slot, commas are
 * removed, Integer.parseInt reads it, and a token it refuses shifts later
 * values up and zeroes the first slot. Observations: BlkArmorInt.pinned-cases.json.
 */
import { BlkParserService } from '../BlkParserService';
import { BLK_ARMOR_CASES, blkArmorCaseText } from './BlkArmorInt.test-helpers';

const parser = new BlkParserService();

function parse(family: string, lines: readonly string[] | null) {
  const result = parser.parse(blkArmorCaseText(family, lines));
  if (!result.success) throw new Error(result.error.errors.join('; '));
  return result.data;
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

  it('names the field, line and value of each token MegaMek cannot read', () => {
    expect(parse('tank', ['11', 'abc', '13', '14', '15']).warnings).toEqual([
      "armor line 2: 'abc' is not an integer; MegaMek drops it, moves later values up and zeroes the first value, reading [0, 13, 14, 15, 0]",
    ]);
    expect(
      parse('asf', ['abc', '12', 'xyz', '14']).warnings.map(
        (warning) => warning.split(';')[0],
      ),
    ).toEqual([
      "armor line 1: 'abc' is not an integer",
      "armor line 3: 'xyz' is not an integer",
    ]);
  });

  it.each([
    'base',
    'empty_mid',
    'ws_mid',
    'plus_mid',
    'minus_mid',
    'comma_mid',
    'fullwidth_mid',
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
