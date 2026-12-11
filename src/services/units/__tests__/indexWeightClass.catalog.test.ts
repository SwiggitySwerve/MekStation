import fs from 'node:fs';
import path from 'node:path';

import { toAerospaceCatalogWeightClassToken } from '@/utils/construction/aerospace/weightClass';
import { toVehicleCatalogWeightClassToken } from '@/utils/construction/vehicle/weightClass';

import { mapRawIndexEntry, type RawUnitIndexEntry } from '../unitIndexMapper';

// The list and compendium read weight class from the index row, the detail
// page from the unit file. Every shipped row must agree with its own file.
const root = path.resolve(__dirname, '../../../../');

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function rows(family: string) {
  const dir = path.join(root, 'public/data/units', family);
  return readJson<{ units: RawUnitIndexEntry[] }>(
    path.join(dir, 'index.json'),
  ).units.map((row) => ({
    row,
    unit: readJson<RawUnitIndexEntry & { weightClass?: string }>(
      path.join(dir, row.path),
    ),
  }));
}

function mismatches(found: readonly (string | undefined)[][]): string[] {
  return found
    .filter(([, indexed, expected]) => indexed !== expected)
    .map(([id, indexed, expected]) => `${id}: ${indexed} != ${expected}`);
}

it('maps every aerospace index row to its catalog weightClass', () => {
  const found = rows('aerospace').map(({ row, unit }) => [
    row.id,
    toAerospaceCatalogWeightClassToken(
      mapRawIndexEntry(row, 'aerospace').weightClass,
    ),
    unit.weightClass,
  ]);
  expect(found).toHaveLength(620);
  expect(mismatches(found)).toEqual([]);
});

it('maps every capital index row to the class its catalog file derives', () => {
  // Capital files store no weightClass; derive it from the file's own fields.
  const found = rows('capital').map(({ row, unit }) => [
    row.id,
    mapRawIndexEntry(row, 'capital').weightClass,
    mapRawIndexEntry(
      { ...row, unitType: unit.unitType, subType: unit.subType },
      'capital',
    ).weightClass,
  ]);
  expect(found).toHaveLength(394);
  expect(mismatches(found)).toEqual([]);
});

it('maps every vehicle index row to its catalog weightClass', () => {
  // Support vehicles size by movement mode, so their rows carry motionType.
  const found = rows('vehicles').map(({ row, unit }) => [
    row.id,
    toVehicleCatalogWeightClassToken(
      mapRawIndexEntry(row, 'vehicles').weightClass,
    ),
    unit.weightClass,
  ]);
  expect(found).toHaveLength(1444);
  expect(mismatches(found)).toEqual([]);
});
