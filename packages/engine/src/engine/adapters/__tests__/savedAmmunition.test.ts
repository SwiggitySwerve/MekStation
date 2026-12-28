/**
 * Some catalog ammunition has the id of its weapon (`rotaryac2`). A save marks
 * such a mount `isAmmo`, and the battle must not mount a gun for it. Every
 * superheavy catalog 'Mech (two bins can share a slot) is checked here, and one
 * Quad whose ammunition has its weapon's id.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

import type { IAdaptedUnit } from '../../types';

import { adaptUnitFromData } from '../CompendiumAdapter';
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
const units = (readdirSync(root, { recursive: true }) as string[])
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(join(root, file), 'utf8')))
  .filter((unit) => unit.tonnage > 100 || unit.id === 'ursa-ura-2a');

const weapons = (unit: IAdaptedUnit) =>
  unit.weapons.map(({ name, location }) => `${name}@${location}`).sort();

const bins = (unit: IAdaptedUnit) =>
  Object.values(unit.ammoState ?? {})
    .map((bin) => `${bin.weaponType}@${bin.location}:${bin.remainingRounds}`)
    .sort();

it('covers the superheavy catalog, two-legged and Tripod', () => {
  const heavy = units.filter((unit) => unit.tonnage > 100);
  expect(new Set(heavy.map((unit) => unit.configuration))).toEqual(
    new Set(['Biped', 'Tripod']),
  );
});

it.each(units.map((unit) => [unit.id, unit]))(
  'gives the saved copy of %s the weapons and ammunition of the original',
  (_id, unit) => {
    const document = save(load(unit, true));
    const original = adaptUnitFromData(unit);
    const saved = adaptUnitFromData({ ...document, id: unit.id });

    expect(weapons(saved)).toEqual(weapons(original));
    expect(bins(saved)).toEqual(bins(original));
    // Opening the save and saving again changes nothing it mounts.
    const again = save(load(document, false));
    expect(again.equipment).toEqual(document.equipment);
    expect(again.criticalSlots).toEqual(document.criticalSlots);
  },
);
