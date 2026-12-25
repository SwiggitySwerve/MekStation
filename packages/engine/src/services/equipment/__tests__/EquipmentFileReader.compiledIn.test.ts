/**
 * The browser reads the equipment lists that are compiled into its code. They
 * must be the committed files, every one that index.json lists, unchanged.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { OFFICIAL_EQUIPMENT_FILES } from '@/utils/construction/equipmentBVCatalogData';

import { readJsonFile } from '../EquipmentFileReader';
import { EquipmentLoaderService } from '../EquipmentLoaderService';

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

it('answers null for a file the catalog does not have', async () => {
  await expect(readJsonFile('weapons/none.json', '')).resolves.toBeNull();
});
