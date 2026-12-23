/**
 * The MTF writer carries the gyro and native weapon quirks that MegaMek
 * 48fcb2f64 writes (Mek.java:5241-5247 weaponquirk lines; Mek.java:5312-5319
 * gyro line whenever the cockpit/gyro pair is not standard, using
 * Mek.GYRO_STRING, Mek.java:185-186) and reads (MtfFile.java:252-259,645-649).
 *
 * @spec openspec/specs/serialization-formats/spec.md
 */

jest.unmock('@/services/conversion/MTFExportService');
jest.unmock('@/services/conversion/MTFParserService');

import { MTFExportService } from '@/services/conversion/MTFExportService';
import { MTFParserService } from '@/services/conversion/MTFParserService';

import { createMinimalUnit } from './MTFExportService.test-helpers';

function roundTrip(overrides: Parameters<typeof createMinimalUnit>[0]) {
  const exported = new MTFExportService().export(createMinimalUnit(overrides));
  if (!exported.success || !exported.content)
    throw new Error(exported.errors.join('\n'));
  const parsed = new MTFParserService().parse(exported.content);
  if (!parsed.success || !parsed.unit) throw new Error(parsed.errors.join());
  return { content: exported.content, unit: parsed.unit };
}

describe('MTF gyro line', () => {
  it.each([
    ['XL', 'XL Gyro'],
    ['COMPACT', 'Compact Gyro'],
    ['HEAVY_DUTY', 'Heavy Duty Gyro'],
  ])('writes and reads back a %s gyro', (type, line) => {
    const { content, unit } = roundTrip({ gyro: { type } });
    expect(content.split('\n')).toContain(`gyro:${line}`);
    expect(unit.gyro.type).toBe(type);
  });

  it('writes no gyro line for a standard cockpit and gyro', () => {
    const { content } = roundTrip({});
    expect(content).not.toMatch(/^gyro:/m);
  });

  it('writes the standard gyro beside a non-standard cockpit, as Java does', () => {
    const { content, unit } = roundTrip({ cockpit: 'Small' });
    expect(content.split('\n')).toContain('gyro:Standard Gyro');
    expect(unit.gyro.type).toBe('STANDARD');
  });

  it('refuses a gyro with no MTF name instead of writing Standard', () => {
    const exported = new MTFExportService().export(
      createMinimalUnit({ gyro: { type: 'WOBBLY' } }),
    );
    expect(exported.success).toBe(false);
    expect(exported.errors.join()).toMatch(/gyro/i);
  });
});

describe('MTF weapon quirks', () => {
  it('writes native slot-keyed weapon quirks that read back unchanged', () => {
    const weaponQuirks = {
      'RA:1:Medium Laser': ['accurate_weapon', 'stable_weapon'],
      'LT:3:ISLRM10': ['improved_cooling_jacket'],
    };
    const { content, unit } = roundTrip({ quirks: [], weaponQuirks });
    expect(content.split('\n')).toEqual(
      expect.arrayContaining([
        'weaponquirk:accurate_weapon:RA:1:Medium Laser',
        'weaponquirk:stable_weapon:RA:1:Medium Laser',
        'weaponquirk:improved_cooling_jacket:LT:3:ISLRM10',
      ]),
    );
    expect(unit.weaponQuirks).toEqual(weaponQuirks);
  });

  it('keeps unit quirks first and writes nothing for a legacy name key', () => {
    const { content, unit } = roundTrip({
      quirks: ['command_mech'],
      weaponQuirks: { 'Medium Laser': ['accurate_weapon'] },
    });
    expect(content).toMatch(/^quirk:command_mech$/m);
    expect(content).not.toMatch(/weapon_?quirk:/);
    expect(unit.weaponQuirks).toBeUndefined();
  });
});
