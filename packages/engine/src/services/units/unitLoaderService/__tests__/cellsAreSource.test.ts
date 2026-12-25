import { readFileSync } from 'node:fs';
import path from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

import type { IRawSerializedUnit } from '../types';

import { UnitLoaderService } from '../unitLoader';

// Published 'Mechs whose list leaves out something that their cells hold.
const units = path.join(process.cwd(), 'public/data/units/battlemechs');
const read = (model: string): IRawSerializedUnit => {
  const index: { units: { chassis: string; model: string; path: string }[] } =
    JSON.parse(readFileSync(path.join(units, 'index.json'), 'utf8'));
  const entry = index.units.find((u) => `${u.chassis} ${u.model}` === model);
  if (!entry) throw new Error(`Missing ${model}`);
  return JSON.parse(readFileSync(path.join(units, entry.path), 'utf8'));
};
const load = (unit: IRawSerializedUnit, isCanonical = false) =>
  new UnitLoaderService().mapToUnitState(unit, isCanonical).equipment;

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

it('gives an unarmed published unit the heat sinks of its cells', () => {
  const revenant = read('Revenant UBM-2R7');
  const sinks = (unit: IRawSerializedUnit, isCanonical = false) =>
    load(unit, isCanonical).filter((i) => i.equipmentId === 'double-heat-sink');

  expect(sinks(revenant, true)).toHaveLength(3);
  expect(sinks({ ...revenant, mtfSource: { text: '' } })).toHaveLength(3);
  // A saved design places what it lists: a sink taken out stays out.
  expect(sinks(revenant)).toHaveLength(0);
});

it('mounts a Chaff Pod that only a cell names', () => {
  const charger = read('Charger CGR-1X1');
  const equipment = charger.equipment?.filter((i) => i.id !== 'chaffpod');
  expect(equipment).not.toEqual(charger.equipment);

  expect(
    load({ ...charger, equipment }).filter((i) => i.equipmentId === 'chaffpod'),
  ).toMatchObject([{ location: 'Left Torso', slots: [11], weight: 1 }]);
});

it('keeps a split gun in the torso that lists it', () => {
  const gyr = read('Night Gyr T');
  const equipment = gyr.equipment?.map((item) =>
    item.id === 'lb-20-x-ac' ? { ...item, slots: [2] } : item,
  );

  expect(
    load({ ...gyr, equipment }).find((i) => i.name === 'LB 20-X AC (Clan)'),
  ).toMatchObject({
    location: 'Right Torso',
    slots: [2],
    splitSlots: { location: 'Right Arm', slots: [2, 3, 4, 5, 6, 7, 8, 9] },
  });
});
