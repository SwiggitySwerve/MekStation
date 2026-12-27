import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';

import { resolveVehicleVariableMass } from '../variableEquipmentMass';
import { accessoryMassDelta } from './accessoryMassDelta.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
// MegaMek 48fcb2f64 MiscType.java:702-703, RoundWeight.java:58-68.
it.each([
  [70, false, 3],
  [62.5, false, 2.5],
  [62.51, false, 3],
  [1.3, true, 0.052],
  [1.3, false, 0.5],
])(
  'resolves limited-amphibious chassis on %s tons with support=%s',
  (tonnage, isSupportVehicle, expected) => {
    expect(
      resolveVehicleVariableMass(
        {
          id: 'limitedamphibiouschassis',
          weight: 0,
          special: ['Variable weight'],
        },
        'islimitedamphibiouschassis',
        {
          tonnage: Number(tonnage),
          isSupportVehicle: Boolean(isSupportVehicle),
        },
      ),
    ).toBe(expected);
  },
);
// MiscType.java:660-666,704-705 at the same pin. Support sealing belongs
// to its structure modifier; combat chassis modifications weigh 10%.
it.each([
  ['fullyamphibiouschassis', 55, false, 5.5],
  ['fullyamphibiouschassis', 55.01, false, 6],
  ['fullyamphibiouschassis', 1.3, true, 0.13],
  ['environmental-sealed-chassis', 55, false, 5.5],
  ['environmental-sealed-chassis', 55.01, false, 6],
  ['environmental-sealed-chassis', 1.3, false, 0.5],
  ['environmental-sealed-chassis', 1.3, true, 0],
  ['environmental-sealed-chassis', 55, true, 0],
])(
  '%s on %s tons with support=%s uses native chassis mass',
  (id, tonnage, isSupportVehicle, expected) => {
    expect(
      resolveVehicleVariableMass({ id: String(id), weight: 0 }, String(id), {
        tonnage: Number(tonnage),
        isSupportVehicle: Boolean(isSupportVehicle),
      }),
    ).toBe(expected);
  },
);

it.each([
  ['Prowler Multi-Terrain Vehicle', 5.5],
  ['Prowler Multi-Terrain Vehicle (Sealed)', 5.5],
  ['Ajax Assault Tank (Sealed)', 9],
  ['MHI Amphibious APC', 3.5],
  ['Manticore II Heavy Tank', 7],
  ['Mamono IFV', 3],
])(
  '%s charges its native chassis contribution independently of other equipment',
  (name, mass) => {
    const state = mapToVehicleState(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/data/units/vehicles', `${name}.json`),
          'utf8',
        ),
      ),
    );
    const resolve = (id: string, isAmmo?: boolean) =>
      getEquipmentLookupService().getMountedById(id, isAmmo === true);
    const delta = accessoryMassDelta(
      state,
      [
        'fullyamphibiouschassis',
        'environmental-sealed-chassis',
        'limitedamphibiouschassis',
      ],
      resolve,
    );
    expect(delta.equipment).toBe(mass);
    expect(delta.taken).toBe(mass);
  },
);
