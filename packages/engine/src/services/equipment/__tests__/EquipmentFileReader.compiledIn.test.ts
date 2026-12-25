/**
 * The browser reads the equipment lists that are compiled into its code. They
 * must be the committed files, every one that index.json lists, unchanged.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import {
  index as mechs,
  load as loadMech,
} from '@/utils/construction/__tests__/bvAdapter.catalog.test-helpers';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { OFFICIAL_EQUIPMENT_FILES } from '@/utils/construction/equipmentBVCatalogData';

import { readJsonFile } from '../EquipmentFileReader';
import { EquipmentLoaderService } from '../EquipmentLoaderService';
import { EquipmentRegistry } from '../EquipmentRegistry';

const onDisk = (file: string): string =>
  JSON.stringify(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
  );

const listed = (
  JSON.parse(onDisk('index.json')) as {
    files: Record<string, Record<string, string>>;
  }
).files;
const files = [
  'index.json',
  ...Object.values(listed).flatMap((category) => Object.values(category)),
];

it('has every listed file and no other', () => {
  expect(Object.keys(OFFICIAL_EQUIPMENT_FILES).sort()).toEqual(files.sort());
});

it('loads the whole catalog without a request and leaves the lists as they are', async () => {
  const fetchMock = jest.fn();
  global.fetch = fetchMock;
  const result = await new EquipmentLoaderService().loadOfficialEquipment();
  expect(result).toMatchObject({ success: true, errors: [], warnings: [] });
  expect(fetchMock).not.toHaveBeenCalled();
  for (const file of files)
    expect(JSON.stringify(await readJsonFile(file, ''))).toBe(onDisk(file));
});

function freezeAll(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value))
    return;
  Object.freeze(value);
  Object.values(value).forEach(freezeAll);
}

// The catalog and the Battle Value code read the same objects, so neither may
// change them. A write to a frozen object throws.
it('serves the catalog and Battle Values from lists that nothing writes to', async () => {
  const sample = mechs.units.filter((_, i) => i % 40 === 0).map(loadMech);
  const before = sample.map((unit) => calculateUnitBV(unit));
  freezeAll(OFFICIAL_EQUIPMENT_FILES);

  const registry = new EquipmentRegistry();
  await expect(registry.initialize()).resolves.toBe('ready');
  const items = files
    .filter((file) => file !== 'index.json')
    .flatMap(
      (file) =>
        (JSON.parse(onDisk(file)) as { items: { id: string; name: string }[] })
          .items,
    );
  for (const { id, name } of items) {
    expect(registry.lookup(id).equipment?.id).toBe(id);
    registry.lookup(name);
  }

  expect(sample.length).toBeGreaterThan(50);
  expect(sample.map((unit) => calculateUnitBV(unit))).toEqual(before);
  for (const file of files)
    expect(JSON.stringify(OFFICIAL_EQUIPMENT_FILES[file])).toBe(onDisk(file));
});

it('answers null for a file the catalog does not have', async () => {
  await expect(readJsonFile('weapons/none.json', '')).resolves.toBeNull();
});
