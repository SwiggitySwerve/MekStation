/**
 * A numeric MTF field the pinned loader cannot read refuses the file, as
 * MegaMek 48fcb2f64 does: Integer.parseInt or a substring throws in getEntity
 * (MtfFile.java:633-636) or while reading lines (MtfFile.java:234-243). Each
 * field is read from the substring Java reads, trimmed only where Java trims.
 *
 * @spec openspec/specs/mtf-parity-validation/spec.md
 */

import { MTFParserService } from '@/services/conversion/MTFParserService';

const VALID = [
  'chassis:Probe',
  'model:PRB-1',
  'mul id:41',
  'Config:Biped',
  'techbase:Inner Sphere',
  'era:3025',
  'rules level:2',
  'mass:50',
  'engine:200 Fusion Engine',
  'structure:IS Standard',
  'heat sinks:10 Single',
  'Base Chassis Heat Sinks:10',
  'walk mp:4',
  'jump mp:0',
  'armor:Standard(Inner Sphere)',
  'LA armor:12',
  'RA armor:12',
  'LT armor:16',
  'RT armor:16',
  'CT armor:20',
  'HD armor:9',
  'LL armor:16',
  'RL armor:16',
  'RTL armor:4',
  'RTR armor:4',
  'RTC armor:6',
  '',
  'Weapons:0',
].join('\n');

function withField(field: string, value: string): string {
  const pattern = new RegExp(`^${field}:.*$`, 'm');
  expect(VALID).toMatch(pattern);
  return VALID.replace(pattern, `${field}:${value}`);
}

function without(field: string): string {
  const pattern = new RegExp(`^${field}:.*\\n`, 'm');
  expect(VALID).toMatch(pattern);
  return VALID.replace(pattern, '');
}

function parse(text: string) {
  return new MTFParserService().parse(text);
}

function expectRefused(text: string, message: string) {
  const result = parse(text);
  expect(result.errors).toEqual([message]);
  expect(result.success).toBe(false);
  expect(result.unit).toBeUndefined();
}

describe('MTFParserService numeric fields', () => {
  it('parses the valid control', () => {
    const result = parse(VALID);
    expect(result.errors).toEqual([]);
    expect(result.unit).toMatchObject({
      tonnage: 50,
      year: 3025,
      rulesLevel: 'STANDARD',
      mulId: 41,
      engine: { rating: 200 },
      heatSinks: { count: 10 },
      baseChassisHeatSinks: 10,
      movement: { walk: 4, jump: 0 },
      armor: {
        allocation: {
          LEFT_ARM: 12,
          LEFT_TORSO: { front: 16, rear: 4 },
        },
      },
    });
  });

  it.each([
    ['LA armor', 'abc', "LA armor: 'abc' is not a number"],
    ['RTL armor', 'abc', "RTL armor: 'abc' is not a number"],
    [
      'LA armor',
      'Standard(Inner Sphere):abc',
      "LA armor: 'abc' is not a number",
    ],
    ['mass', 'abc', "mass: 'abc' is not a number"],
    ['walk mp', 'abc', "walk mp: 'abc' is not a number"],
    ['jump mp', 'abc', "jump mp: 'abc' is not a number"],
    ['era', 'abc', "era: 'abc' is not a number"],
    [
      'Base Chassis Heat Sinks',
      'abc',
      "Base Chassis Heat Sinks: 'abc' is not a number",
    ],
  ])('refuses %s:%s and names the field', (field, value, message) => {
    expectRefused(withField(field, value), message);
  });

  // Pinned Integer.parseInt refuses a numeric prefix, an empty value, a
  // decimal and (where Java does not trim) a leading space. Java outcomes:
  // _scratch/sm-audit-reports/parity-lane/w2328/probe/java-verdicts.tsv.
  it.each([
    ['mass', '50abc'],
    ['mass', ''],
    ['mass', ' 50'],
    ['mass', '50.0'],
    ['era', '3025abc'],
    ['era', ''],
    ['jump mp', '0abc'],
    ['jump mp', ''],
    ['jump mp', ' 0'],
    ['LA armor', '12abc'],
    ['LA armor', ''],
    ['LA armor', ' 12'],
    ['RTC armor', '6abc'],
    ['RTC armor', ''],
    ['RTC armor', ' 6'],
    ['rules level', 'abc'],
    ['rules level', '2abc'],
    ['rules level', ''],
    ['mul id', 'abc'],
    ['mul id', '41abc'],
    ['mul id', ''],
    ['mul id', ' 41'],
    ['Base Chassis Heat Sinks', '10abc'],
    ['Base Chassis Heat Sinks', ''],
    ['Base Chassis Heat Sinks', '10 Double'],
    ['Weapons', 'abc'],
    ['Weapons', ''],
    ['Weapons', ' 0'],
  ])('refuses %s:%j as pinned MegaMek does', (field, value) => {
    expectRefused(
      withField(field, value),
      `${field}: '${value}' is not a number`,
    );
  });

  it('refuses a walk mp prefix or empty value (stored, so not ignored as in Java)', () => {
    expectRefused(
      withField('walk mp', '4abc'),
      "walk mp: '4abc' is not a number",
    );
    expectRefused(withField('walk mp', ''), "walk mp: '' is not a number");
  });

  it('reads the front armor value after the last colon, the rear armor value whole', () => {
    expect(
      parse(withField('LA armor', 'Standard(Inner Sphere):12')).unit?.armor
        .allocation.LEFT_ARM,
    ).toBe(12);
    expectRefused(
      withField('RTC armor', 'Standard(Inner Sphere):6'),
      "RTC armor: 'Standard(Inner Sphere):6' is not a number",
    );
  });

  it.each([
    ['engine', 'abc Fusion Engine'],
    ['engine', '200abc Fusion Engine'],
    ['engine', '200Fusion'],
    ['engine', ''],
    ['engine', ' 200 Fusion Engine'],
    ['heat sinks', 'ab Single'],
    ['heat sinks', '1x Single'],
    ['heat sinks', ''],
    ['heat sinks', '9'],
  ])(
    'refuses %s:%j where the pinned substring is not an integer',
    (field, value) => {
      expectRefused(
        withField(field, value),
        `${field}: '${value}' is not a number`,
      );
    },
  );

  it.each([
    ['bv', 'abc'],
    ['bv', ''],
    ['original era', 'abc'],
  ])('refuses %s:%j although the importer does not keep it', (field, value) => {
    expectRefused(
      `${VALID}\n${field}:${value}`,
      `${field}: '${value}' is not a number`,
    );
  });

  it.each([
    'mass',
    'era',
    'rules level',
    'engine',
    'heat sinks',
    'jump mp',
    'LA armor',
    'RTC armor',
  ])('refuses a file without a %s line, as Java has no default', (field) => {
    expectRefused(without(field), `${field}: missing`);
  });

  it('refuses a quad without front-leg armor and names the quad line', () => {
    const quad = VALID.replace('Config:Biped', 'Config:Quad')
      .replace(/^LA armor:/m, 'FLL armor:')
      .replace(/^RA armor:/m, 'FRL armor:')
      .replace(/^LL armor:/m, 'RLL armor:')
      .replace(/^RL armor:/m, 'RRL armor:');
    expect(parse(quad).errors).toEqual([]);
    expectRefused(quad.replace(/^FLL armor:.*\n/m, ''), 'FLL armor: missing');
  });

  it('refuses a tripod without center-leg armor', () => {
    const tripod = VALID.replace('Config:Biped', 'Config:Tripod');
    expectRefused(tripod, 'CL armor: missing');
    expect(parse(`${tripod}\nCL armor:16`).errors).toEqual([]);
  });

  it('keeps the defaults Java has for a missing line', () => {
    const unit = parse(
      without('walk mp')
        .replace(/^mul id:.*\n/m, '')
        .replace(/^Base Chassis Heat Sinks:.*\n/m, '')
        .replace(/^Weapons:.*$/m, ''),
    ).unit;
    expect(unit?.movement.walk).toBe(0);
    expect(unit?.mulId).toBeUndefined();
    expect(unit?.baseChassisHeatSinks).toBeUndefined();
  });

  it.each([
    ['era', ' 3025', { year: 3025 }],
    ['rules level', ' 3', { rulesLevel: 'ADVANCED' }],
    ['rules level', '03', { rulesLevel: 'ADVANCED' }],
    ['rules level', '+3', { rulesLevel: 'ADVANCED' }],
    ['Base Chassis Heat Sinks', ' 12', { baseChassisHeatSinks: 12 }],
    ['mass', '+50', { tonnage: 50 }],
    ['mul id', '+41', { mulId: 41 }],
    ['engine', '+200 Fusion Engine', { engine: { rating: 200 } }],
    ['heat sinks', '12', { heatSinks: { count: 12, type: 'SINGLE' } }],
    ['walk mp', ' 4', { movement: { walk: 4, jump: 0 } }],
  ])('accepts %s:%j as pinned MegaMek reads it', (field, value, expected) => {
    const result = parse(withField(field, value));
    expect(result.errors).toEqual([]);
    expect(result.unit).toMatchObject(expected);
  });

  it('accepts a blank original era, which Java skips', () => {
    expect(parse(`${VALID}\noriginal era:`).errors).toEqual([]);
  });

  it('refuses a rules level outside the pinned levels', () => {
    expectRefused(
      withField('rules level', '9'),
      "rules level: '9' is not a supported level",
    );
  });
});
