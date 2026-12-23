/** The paid armor tonnage of a Small Craft. Port of test_blk_small_craft_armor_weight.py. */
import fixtures from '../../__tests__/fixtures/aerospace_source_qualifiers.json';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { aircraft, convert, written } from './aerospace-helpers';

function pinned(name: string): string {
  const fixture = fixtures.fixtures.find((row) => row.source.endsWith(name));
  if (!fixture) throw new Error(`No fixture ${name}`);
  return fixture.blk;
}

const DRAGONSTAR = pinned('Dragonstar Assault Transport (3060).blk');
const BUS = pinned('Bus S-7AC.blk');

function craft(changes: Readonly<Record<string, string | undefined>>) {
  return aircraft('SmallCraft', {
    tonnage: '100',
    structural_integrity: '5',
    armor_type: '41',
    armor: '60\n40\n40\n40',
    ...changes,
  });
}

function withWeight(body: string, weight: string): string {
  return `${body}\n<armorWeight>\n${weight}\n</armorWeight>\n`;
}

function paid(body: string) {
  const unit = convert(body);
  expect(validate('unit', unit)).toStrictEqual([]);
  return written(unit.armor ?? null).paidTonnage;
}

describe('Small Craft paid armor tonnage', () => {
  it('is written only when it differs from the installed armor', () => {
    // 150 t, SI 6, 288 points: 16.5 t installed.
    expect(paid(withWeight(DRAGONSTAR, '18.5'))).toBe(18.5);
    expect(paid(withWeight(DRAGONSTAR, '14.5'))).toBe(14.5);
    expect(paid(withWeight(DRAGONSTAR, '16.5'))).toBeUndefined();
    expect(paid(withWeight(DRAGONSTAR, '16.500000000000004'))).toBeUndefined();
    const { armor, ...rest } = written(convert(withWeight(DRAGONSTAR, '18.5')));
    const { paidTonnage, ...installed } = armor;
    expect(paidTonnage).toBe(18.5);
    expect({ ...rest, armor: installed }).toStrictEqual(
      written(convert(DRAGONSTAR)),
    );
  });

  it.each(['0', '0.0', '-0', '-0.0'])('keeps a divergent %s', (zero) => {
    expect(paid(withWeight(DRAGONSTAR, zero))).toBe(0);
  });

  it('leaves out a zero that the free structure armor covers', () => {
    const body = craft({ structural_integrity: '6', armor: '8\n4\n4\n4' });
    expect(paid(withWeight(body, '0'))).toBeUndefined();
  });

  it.each(['armorWeight', 'armorweight', 'ARMORWEIGHT'])(
    'finds the block <%s>',
    (name) => {
      expect(paid(craft({ [name]: '12.5' }))).toBe(12.5);
    },
  );

  it('weighs the Bus with the Inner Sphere armor it states', () => {
    expect(paid(withWeight(BUS, '11'))).toBeUndefined();
    expect(paid(withWeight(BUS, '9'))).toBe(9);
    expect(paid(withWeight(BUS, '0'))).toBe(0);
  });

  it.each([
    [{ armor_tech_level: '-1' }, '11'],
    [{ armor_tech: '1' }, '11'],
    [{ armor_tech_level: '2', armor_tech: '1' }, '9'],
  ])('takes the armor side of a Clan craft from %j', (levels, installed) => {
    const body = craft({
      type: 'Clan Level 2',
      armor: '96\n30\n30\n40',
      ...levels,
    });
    expect(paid(withWeight(body, installed))).toBeUndefined();
    expect(paid(withWeight(body, '12'))).toBe(12);
  });

  it.each([
    [{ armor_type: '40', armor: '40\n20\n20\n20' }, '8.5', '5'],
    [
      {
        type: 'Mixed (Clan Chassis) Advanced',
        armor_type: '19',
        armor: '80\n60\n60\n60',
      },
      '10',
      '13.5',
    ],
    [{ armor_type: '0' }, '10', '12'],
  ])('weighs %j as %s tons', (changes, installed, other) => {
    expect(paid(withWeight(craft(changes), installed))).toBeUndefined();
    expect(paid(withWeight(craft(changes), other))).toBe(Number(other));
  });

  it.each(['FixedWingSupport', 'Aero', 'AeroSpaceFighter', 'ConvFighter'])(
    'never reads the block of %s',
    (unitType) => {
      for (const value of ['99.5', 'not-a-number', '-5', ''])
        expect(
          paid(aircraft(unitType, { armorWeight: value })),
        ).toBeUndefined();
    },
  );

  it.each([
    '',
    '   ',
    '10\n20',
    '-0.5',
    '0x10',
    'abc',
    'NaN',
    'Infinity',
    '-Infinity',
    '1e999',
  ])('rejects the weight %j', (value) => {
    expect(() => convert(craft({ armorWeight: value }))).toThrow(SourceError);
  });

  it.each([
    [
      { armorWeight: '12', armorweight: '14' },
      "Duplicate SmallCraft <armorWeight> tags: ['armorWeight', 'armorweight']",
    ],
    [
      { structural_integrity: undefined },
      'Missing required SmallCraft <structural_integrity> tag for <armorWeight>',
    ],
    [
      { structural_integrity: '-1' },
      'Invalid SmallCraft structural_integrity: -1 (expected 0..1000000)',
    ],
    [{ armor: undefined }, 'Missing required SmallCraft <armor> tag'],
    [{ armor: '60\n40\n40' }, 'Expected 4 SmallCraft armor values, found 3'],
    [{ armor: '60\nbad\n40\n40' }, "Invalid SmallCraft armor value: 'bad'"],
    [{ armor: '60\n-4\n40\n40' }, 'Invalid SmallCraft armor value: -4'],
    [{ tonnage: '0' }, 'Invalid SmallCraft tonnage for <armorWeight>: 0'],
    [{ armor_tech_level: 'abc' }, "Invalid SmallCraft armor_tech_level: 'abc'"],
  ])('rejects %j', (changes, message) => {
    const body = craft({ armorWeight: '12', ...changes });
    expect(() => convert(body)).toThrow(message);
    expect(() => convert(body)).toThrow(SourceError);
  });

  it('rejects the armor the app cannot weigh', () => {
    const body = craft({ armor_type: '14', armorWeight: '12' });
    expect(() => convert(body)).toThrow(SourceError);
  });

  it('is left out for BAR and patchwork armor', () => {
    expect(
      paid(craft({ armor_type: '47', armorWeight: '12' })),
    ).toBeUndefined();
    const patchwork = craft({
      armor_type: '7',
      'Left Side_armor_type': '19',
      'Right Side_armor_type': '20',
      armorWeight: '12',
    });
    expect(paid(patchwork)).toBeUndefined();
  });
});
