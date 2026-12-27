/** A saved copy of a catalog 'Mech fights with the weapon quirks of the original. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  projectCustomCombatSnapshot,
  recordedCustomCombatSnapshotSchema,
} from '@/types/contracts/CustomCombatSnapshot';

import type { IAdaptedUnit } from '../../types';

import {
  adaptUnitFromData,
  fullUnitFromCustomSnapshot,
} from '../CompendiumAdapter';
import { load, save } from './savedDesign.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const root = join(process.cwd(), 'public/data/units/battlemechs');
const paths = readdirSync(root, { recursive: true }) as string[];

function catalog(name: string) {
  const path = paths.find((file) => file.endsWith(`/${name}.json`));
  return JSON.parse(readFileSync(join(root, path ?? name), 'utf8'));
}

/** The library document of the editor's copy of a catalog 'Mech. */
function savedCopy(name: string): Record<string, unknown> {
  return save(load(catalog(name), true));
}

/** Each battle weapon with its quirks. A save may list weapons in another order. */
const quirksByWeapon = (unit: IAdaptedUnit) =>
  unit.weapons
    .map((weapon) =>
      JSON.stringify([
        weapon.name,
        weapon.location,
        unit.weaponQuirks?.[weapon.id] ?? [],
      ]),
    )
    .sort();

it.each([
  ['biped', 'Cestus CTS-6Y'],
  ['quad', 'Ursa URA-2A'],
  ['LAM', 'Screamer LAM SCR-1X-LAM'],
])('fights a saved %s with its weapon quirks (%s)', (_kind, name) => {
  const original = adaptUnitFromData(catalog(name));
  const snapshot = projectCustomCombatSnapshot(savedCopy(name));
  if (!snapshot) throw new Error('Expected a combat snapshot');
  const saved = adaptUnitFromData(fullUnitFromCustomSnapshot(snapshot));

  expect(Object.keys(original.weaponQuirks ?? {}).length).toBeGreaterThan(0);
  expect(quirksByWeapon(saved)).toEqual(quirksByWeapon(original));
});

it('keeps a snapshot recorded without weapon quirks as it was', () => {
  const snapshot = projectCustomCombatSnapshot(savedCopy('Cestus CTS-6Y'));
  if (!snapshot || !('weaponQuirks' in snapshot))
    throw new Error('Expected a snapshot with weapon quirks');
  const { weaponQuirks: _later, ...earlier } = snapshot;
  const read = recordedCustomCombatSnapshotSchema.parse(earlier);

  expect(JSON.stringify(read)).toBe(JSON.stringify(earlier));
  expect(
    adaptUnitFromData(fullUnitFromCustomSnapshot(read)).weaponQuirks,
  ).toBeUndefined();
});

it('records no weapon quirk key for a design without any', () => {
  const snapshot = projectCustomCombatSnapshot({
    ...savedCopy('Atlas AS7-D'),
    weaponQuirks: {},
  });

  expect(snapshot).not.toBeNull();
  expect(snapshot).not.toHaveProperty('weaponQuirks');
});
