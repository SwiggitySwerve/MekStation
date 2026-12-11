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

/** The refusal for a `field:` line Java cannot parse: its number and text. */
function badLine(
  text: string,
  field: string,
  rule = `${field} must be a whole number`,
): string {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => line.startsWith(`${field}:`));
  expect(index).toBeGreaterThanOrEqual(0);
  return `line ${index + 1} ${JSON.stringify(lines[index])}: ${rule}`;
}

const ENGINE_RULE =
  'engine rating must be a whole number followed by a space and the engine type';
const HEAT_SINK_RULE =
  'heat sink count must be a whole number in the two characters after the colon';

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
    [
      'LA armor',
      'abc',
      'line 16 "LA armor:abc": LA armor must be a whole number',
    ],
    [
      'RTL armor',
      'abc',
      'line 24 "RTL armor:abc": RTL armor must be a whole number',
    ],
    [
      'LA armor',
      'Standard(Inner Sphere):abc',
      'line 16 "LA armor:Standard(Inner Sphere):abc": LA armor must be a whole number',
    ],
    ['mass', 'abc', 'line 8 "mass:abc": mass must be a whole number'],
    ['mass', '50.0', 'line 8 "mass:50.0": mass must be a whole number'],
    ['walk mp', 'abc', 'line 13 "walk mp:abc": walk mp must be a whole number'],
    ['jump mp', 'abc', 'line 14 "jump mp:abc": jump mp must be a whole number'],
    ['era', 'abc', 'line 6 "era:abc": era must be a whole number'],
    [
      'Base Chassis Heat Sinks',
      'abc',
      'line 12 "Base Chassis Heat Sinks:abc": Base Chassis Heat Sinks must be a whole number',
    ],
    ['engine', '300', `line 9 "engine:300": ${ENGINE_RULE}`],
    ['heat sinks', '9', `line 11 "heat sinks:9": ${HEAT_SINK_RULE}`],
    [
      'mass',
      '2147483648',
      'line 8 "mass:2147483648": mass must be between -2147483648 and 2147483647',
    ],
  ])(
    'refuses %s:%s, naming the line and the field',
    (field, value, message) => {
      expectRefused(withField(field, value), message);
    },
  );

  it('accepts the largest int Java reads', () => {
    const result = parse(withField('mass', '2147483647'));
    expect(result.errors).toEqual([]);
    expect(result.unit?.tonnage).toBe(2147483647);
  });

  it('names a missing required line', () => {
    expectRefused(without('mass'), 'no "mass:" line (mass is required)');
  });

  it('numbers the line from the top of the file', () => {
    expectRefused(
      `\n\n${withField('mass', 'abc')}`,
      'line 10 "mass:abc": mass must be a whole number',
    );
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
    const text = withField(field, value);
    expectRefused(text, badLine(text, field));
  });

  it('refuses a walk mp prefix or empty value (stored, so not ignored as in Java)', () => {
    expectRefused(
      withField('walk mp', '4abc'),
      'line 13 "walk mp:4abc": walk mp must be a whole number',
    );
    expectRefused(
      withField('walk mp', ''),
      'line 13 "walk mp:": walk mp must be a whole number',
    );
  });

  it('reads the front armor value after the last colon, the rear armor value whole', () => {
    expect(
      parse(withField('LA armor', 'Standard(Inner Sphere):12')).unit?.armor
        .allocation.LEFT_ARM,
    ).toBe(12);
    expectRefused(
      withField('RTC armor', 'Standard(Inner Sphere):6'),
      'line 26 "RTC armor:Standard(Inner Sphere):6": RTC armor must be a whole number',
    );
  });

  it.each([
    ['engine', 'abc Fusion Engine', ENGINE_RULE],
    ['engine', '200abc Fusion Engine', ENGINE_RULE],
    ['engine', '200Fusion', ENGINE_RULE],
    ['engine', '', ENGINE_RULE],
    ['engine', ' 200 Fusion Engine', ENGINE_RULE],
    ['heat sinks', 'ab Single', HEAT_SINK_RULE],
    ['heat sinks', '1x Single', HEAT_SINK_RULE],
    ['heat sinks', '', HEAT_SINK_RULE],
    ['heat sinks', '9', HEAT_SINK_RULE],
  ])(
    'refuses %s:%j where the pinned substring is not an integer',
    (field, value, rule) => {
      const text = withField(field, value);
      expectRefused(text, badLine(text, field, rule));
    },
  );

  it.each([
    ['bv', 'abc'],
    ['bv', ''],
    ['original era', 'abc'],
  ])('refuses %s:%j although the importer does not keep it', (field, value) => {
    const text = `${VALID}\n${field}:${value}`;
    expectRefused(text, badLine(text, field));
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
    expectRefused(without(field), `no "${field}:" line (${field} is required)`);
  });

  it('refuses a quad without front-leg armor and names the quad line', () => {
    const quad = VALID.replace('Config:Biped', 'Config:Quad')
      .replace(/^LA armor:/m, 'FLL armor:')
      .replace(/^RA armor:/m, 'FRL armor:')
      .replace(/^LL armor:/m, 'RLL armor:')
      .replace(/^RL armor:/m, 'RRL armor:');
    expect(parse(quad).errors).toEqual([]);
    expectRefused(
      quad.replace(/^FLL armor:.*\n/m, ''),
      'no "FLL armor:" line (FLL armor is required)',
    );
  });

  it('refuses a tripod without center-leg armor', () => {
    const tripod = VALID.replace('Config:Biped', 'Config:Tripod');
    expectRefused(tripod, 'no "CL armor:" line (CL armor is required)');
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

  // MtfFile.java:737 trims every line, with String.trim (chars <= U+0020).
  it.each([
    ['mass', '  mass:100', { tonnage: 100 }],
    ['mass', '\tmass:100', { tonnage: 100 }],
    ['mass', 'mass:100\u0001', { tonnage: 100 }],
    ['LA armor', ' LA armor:34', { armor: { allocation: { LEFT_ARM: 34 } } }],
    ['LA armor', '\tLA armor:34', { armor: { allocation: { LEFT_ARM: 34 } } }],
    ['era', '  era:3050', { year: 3050 }],
    ['engine', '\tengine:250 Fusion Engine', { engine: { rating: 250 } }],
  ])('trims the %s line first, as Java does: %j', (field, line, expected) => {
    const result = parse(VALID.replace(new RegExp(`^${field}:.*$`, 'm'), line));
    expect(result.errors).toEqual([]);
    expect(result.unit).toMatchObject(expected);
  });

  it('reads an indented Weapons line, as Java does', () => {
    const result = parse(
      VALID.replace(/^Weapons:0$/m, '  Weapons:1\nMedium Laser, Left Arm'),
    );
    expect(result.errors).toEqual([]);
    expect(result.unit?.equipment).toEqual([
      expect.objectContaining({ id: 'medium-laser', location: 'LEFT_ARM' }),
    ]);
  });

  it('keeps indented quirk and system manufacturer lines, as Java does', () => {
    const indented = [
      VALID,
      'quirk:battle_fists_la',
      'weaponquirk:jam_weapon:LA:0:Medium Laser',
      'systemmanufacturer:CHASSIS:Foundation',
    ]
      .join('\n')
      .split('\n')
      .map((line) => `  ${line}`)
      .join('\n');
    const result = parse(indented);
    expect(result.errors).toEqual([]);
    expect(result.unit?.quirks).toEqual(['battle_fists_la']);
    expect(result.unit?.weaponQuirks).toEqual({
      'LA:0:Medium Laser': ['jam_weapon'],
    });
    expect(result.unit?.fluff?.systemManufacturer).toEqual({
      CHASSIS: 'Foundation',
    });
  });

  it('keeps a trailing no-break space, which Java trim does not remove', () => {
    const text = withField('mass', '100 ');
    expectRefused(text, badLine(text, 'mass'));
  });

  it('accepts a blank original era, which Java skips', () => {
    expect(parse(`${VALID}\noriginal era:`).errors).toEqual([]);
  });

  it('refuses a rules level outside the pinned levels', () => {
    for (const level of ['9', '0']) {
      const text = withField('rules level', level);
      expectRefused(
        text,
        badLine(text, 'rules level', 'rules level must be 1 to 5'),
      );
    }
  });
});
