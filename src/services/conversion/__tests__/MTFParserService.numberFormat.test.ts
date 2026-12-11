/**
 * A numeric MTF field with no integer value refuses the file, as the pinned
 * loader does (Integer.parseInt throws in getEntity; MtfFile.java:633-636), instead of
 * passing NaN on to the unit contract.
 *
 * @spec openspec/specs/mtf-parity-validation/spec.md
 */

import { MTFParserService } from '@/services/conversion/MTFParserService';

const VALID = [
  'chassis:Probe',
  'model:PRB-1',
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
].join('\n');

function withField(field: string, value: string): string {
  const pattern = new RegExp(`^${field}:.*$`, 'm');
  expect(VALID).toMatch(pattern);
  return VALID.replace(pattern, `${field}:${value}`);
}

describe('MTFParserService numeric fields', () => {
  it('parses the valid control', () => {
    const result = new MTFParserService().parse(VALID);
    expect(result.errors).toEqual([]);
    expect(result.unit).toMatchObject({
      tonnage: 50,
      year: 3025,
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
    const result = new MTFParserService().parse(withField(field, value));
    expect(result.success).toBe(false);
    expect(result.unit).toBeUndefined();
    expect(result.errors).toEqual([message]);
  });
});
