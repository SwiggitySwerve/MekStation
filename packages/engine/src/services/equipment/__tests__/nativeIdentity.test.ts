import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { normalizeEquipmentId } from '@/utils/construction/equipmentBV/normalization';

import { getEquipmentLookupService } from '../EquipmentLookupService';
import { getEquipmentRegistry } from '../EquipmentRegistry';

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
it.each([
  'clan-flamer',
  'flamer',
  'watchdog-cews',
  'gauss-ammo',
  'lb-2-x-ammo',
])('preserves exact catalog ID %s', (id) => {
  expect(normalizeEquipmentId(id)).toBe(id);
});

it.each(['NovaCEWS:OMNI', 'ISERFlamer:OMNI', 'CLERFlamer:OMNI'])(
  'retains native identity after mount qualifiers: %s',
  (name) => {
    expect(normalizeEquipmentId(name)).toBe(
      normalizeEquipmentId(name.split(':')[0]),
    );
  },
);
