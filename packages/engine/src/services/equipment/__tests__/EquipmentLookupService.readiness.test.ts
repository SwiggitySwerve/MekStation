import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLoader } from '../EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../EquipmentLookupService';

// Replace only browser file transport; load/convert/cache the real official corpus.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (filePath: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', filePath),
        'utf8',
      ),
    ),
}));

beforeEach(() => {
  getEquipmentLoader().clear();
  resetEquipmentLookupService();
});

// MegaMek 48fcb2f64, LongTomCannon.java:60–73 and LongTom.java:57–74.
it('keeps the two Long Tom identities distinct before and after catalog loading', async () => {
  const lookup = getEquipmentLookupService();
  const checkIdentities = () => {
    for (const expected of [
      {
        id: 'long-tom',
        name: 'Long Tom Cannon',
        weight: 20,
        criticalSlots: 15,
        battleValue: 329,
      },
      {
        id: 'islongtom-registry',
        name: 'Long Tom',
        weight: 30,
        criticalSlots: 30,
        battleValue: 368,
      },
    ]) {
      expect(lookup.getById(expected.id)).toMatchObject(expected);
      expect(
        lookup.getAllWeapons().filter((weapon) => weapon.id === expected.id),
      ).toEqual([expect.objectContaining(expected)]);
    }
  };
  expect(lookup.getDataSource()).toBe('fallback');
  checkIdentities();
  await lookup.initialize();
  expect(lookup.getDataSource()).toBe('json');
  checkIdentities();
});
