import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { createSupportRegistryMass } from '@/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { parseMountSourceSize } from '@/utils/equipment/equipmentSize';

import { getEquipmentEntry } from '../../equipmentBVResolver';
import { computeSupportVehicleWeight } from '../supportWeight';
import { resolveVehicleVariableMass } from '../variableEquipmentMass';
import { supportChassisBlk } from './supportChassisBlk.test.helpers';
import sources from './supportSmallVehicle.pinned.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const handler = new SupportVehicleUnitHandler();
const unitFor = (content: string) => {
  const parsed = new BlkParserService().parse(content);
  if (!parsed.success) throw new Error('fixture parse');
  const result = handler.parse(parsed.data.document);
  if (!result.success) throw new Error('handler parse');
  return result.data.unit;
};
// The handler's own wiring: the service-built registry lookup feeds the pure rule.
const weigh = (content: string) => {
  const unit = unitFor(content);
  return computeSupportVehicleWeight(
    unit,
    createSupportRegistryMass(unit.techBase),
  );
};

/**
 * Construction excerpts: mm-data 50f7efef, CC BY-NC-SA 4.0 (prose removed; the
 * paths and hashes identify the complete pinned sources). Expected terms are
 * the pinned MegaMek 48fcb2f64 TestSupportVehicle verifier values, probed from
 * the original classes: getWeightWeapon, getWeightMiscEquip, calculateWeight.
 * Under 5 t, TestEntity weighs weapons at their type tonnage (kilogram
 * rounding, TestSupportVehicle.java:760-770) and the Omni Boreas rows carry a
 * fixed chassis fire-control mass (MiscType.java:707-711).
 */
it.each(sources)('$path equals the pinned Java small-vehicle terms', (row) => {
  const weight = weigh(row.content);
  expect(weight.unresolved).toEqual([]);
  expect(weight.weapons).toBeCloseTo(row.java.weapons, 9);
  expect(weight.miscEquipment).toBeCloseTo(row.java.miscEquipment, 9);
  expect(weight.total).toBeCloseTo(row.java.total, 9);
});

it('charges one extra clip per pintle without adding its mass to the mechanism', () => {
  const row = sources.find((r) => r.path.includes('Ibex RV (Militarized MG)'));
  if (!row) throw new Error('fixture');
  // InfantrySupportMGLightWeapon.java:72,77 (MegaMek 48fcb2f64).
  const weight = weigh(row.content.replaceAll(':SIZE:1.0', ':SIZE:2.0'));
  expect(weight.unresolved).toEqual([]);
  expect(weight.weapons).toBe(0.014);
  expect(weight.miscEquipment).toBe(0.002);
  expect(weight.ammo).toBe(0.004);
});

// The source name "Machine Gun (Light)" is the infantry support gun for every
// unit: it is that item's internal name, and the battle-armor gun only displays
// it (InfantrySupportMGLightWeapon.java:64-73, CLBAMGLight.java:56-57,
// EquipmentType.java:888-896). The battle-armor date (3068) refused this unit.
it('reads the Ibex RV machine guns as the 1950 infantry support gun', () => {
  const row = sources.find((r) => r.path.includes('Ibex RV (Militarized MG)'));
  if (!row) throw new Error('fixture');
  const unit = unitFor(row.content);
  expect(unit.metadata.year).toBe(3049);
  expect(handler.validate(unit).errors.filter((e) => /intro/i.test(e))).toEqual(
    [],
  );
  expect(getEquipmentEntry('Machine Gun (Light)(PT):SIZE:1.0')).toMatchObject({
    id: 'machine-gun-light-registry',
    battleValue: 1.5,
    introductionYear: 1950,
  });
  // MegaMek's Battle Value for the unit.
  expect(handler.calculateBV(unit)).toBe(26);
});

it('charges only the second clip of a size-2 Support Laser (InfantrySupportLaserWeapon.java:77)', () => {
  const row = sources.find((r) => r.path.includes('RRV (Speed)'));
  if (!row) throw new Error('fixture');
  const weight = weigh(row.content);
  expect(weight.ammo).toBe(0.003);
  expect(weigh(row.content.replace(':SIZE:2.0', '')).ammo).toBe(0);
});

// internal_type -1 is MegaMek's T_STRUCTURE_UNKNOWN. A support vehicle's structure
// mass never reads the structure type (TestSupportVehicle.java:778-797), so the
// pinned Java gives 13.5 t and 59.5 t for -1, 0 and an absent tag alike.
it.each(['-1', '0'])(
  'ignores internal_type %s in the structure mass',
  (type) => {
    const content = supportChassisBlk('Medium Laser\nMedium Laser').replace(
      '<fuel>',
      `<internal_type>\n${type}\n</internal_type>\n\n<fuel>`,
    );
    const unit = unitFor(content);
    const weight = computeSupportVehicleWeight(
      unit,
      createSupportRegistryMass(unit.techBase),
    );
    expect(weight.structure).toBe(13.5);
    expect(weight.total).toBe(59.5);
  },
);

// Pure owners.
it.each([
  ['Cargo:SIZE:20.0', 20],
  ['Support Laser:SIZE:2.0', 2],
  ['Communications Equipment:OMNI:SIZE:7.0', 7],
  ['LRT 10', 1],
])('reads the %s mount size as %s', (token, size) => {
  expect(parseMountSourceSize(token)).toBe(size);
});

describe('fire control mass owner', () => {
  const advanced = { id: 'advanced-fire-control', weight: 0 };
  const base = { tonnage: 0.75, isSupportVehicle: true };
  it('uses the fixed Omni chassis mass when positive, whatever the weapons weigh', () => {
    expect(
      resolveVehicleVariableMass(advanced, 'Advanced Fire Control', {
        ...base,
        weaponWeight: 0.4,
        baseChassisFireConWeight: 0.01,
      }),
    ).toBe(0.01);
  });
  it.each([0, undefined])(
    'falls back to a tenth of the weapon mass when the chassis mass is %s',
    (fixed) => {
      expect(
        resolveVehicleVariableMass(advanced, 'Advanced Fire Control', {
          ...base,
          weaponWeight: 0.4,
          baseChassisFireConWeight: fixed,
        }),
      ).toBe(0.04);
    },
  );
});
