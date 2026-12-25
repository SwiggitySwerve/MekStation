/**
 * Deleting a saved design takes it out of its folders, against a real SQLite
 * database: the unit, folder and folder-item routes together.
 */

import unitHandler from '@/pages/api/units/custom/[id]';
import foldersHandler from '@/pages/api/vault/folders';
import itemsHandler from '@/pages/api/vault/folders/[id]/items';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { getVaultService } from '@/services/vault/VaultService';
import { logger } from '@/utils/logger';

import {
  call,
  closeTestDb,
  itemIds,
  openTestDb,
} from '../../databaseRoutes.test-helpers';

const TEST_DB_PATH = './data/test-custom-unit-delete-folders.db';

function createUnit(variant: string): string {
  const created = getUnitRepository().create({
    chassis: 'Marauder',
    variant,
    data: { chassis: 'Marauder', variant, tonnage: 75 },
  });
  if (!created.success) throw new Error(created.error.message);
  return created.data.id;
}

async function createFolderHolding(
  name: string,
  unitIds: readonly string[],
): Promise<string> {
  const created = await call(foldersHandler, 'POST', {}, { name });
  const { id } = created.body.folder as { id: string };
  await call(
    itemsHandler,
    'POST',
    { id },
    { items: unitIds.map((itemId) => ({ itemId, itemType: 'unit' })) },
  );
  return id;
}

beforeAll(() => {
  resetUnitRepository();
  openTestDb(TEST_DB_PATH);
});

afterAll(() => {
  resetUnitRepository();
  closeTestDb(TEST_DB_PATH);
});

describe('DELETE /api/units/custom/[id] and folders', () => {
  it('takes the deleted design out of every folder and leaves the others', async () => {
    const gone = createUnit('MAD-DEL');
    const kept = createUnit('MAD-KEEP');
    const first = await createFolderHolding('Lance One', [gone, kept]);
    const second = await createFolderHolding('Lance Two', [gone]);
    expect((await itemIds(first)).sort()).toEqual([gone, kept].sort());

    const deleted = await call(unitHandler, 'DELETE', { id: gone });

    expect(deleted.status).toBe(200);
    expect(await itemIds(first)).toEqual([kept]);
    expect(await itemIds(second)).toEqual([]);
    expect((await getVaultService().getFolder(second))?.itemCount).toBe(0);
  });

  it('still reports the deletion when the folders cannot be cleaned, and logs it', async () => {
    const id = createUnit('MAD-LOG');
    const failure = new Error('folder table is locked');
    const clean = jest
      .spyOn(getVaultService(), 'removeItemFromAllFolders')
      .mockRejectedValueOnce(failure);
    const log = jest.spyOn(logger, 'error');

    const deleted = await call(unitHandler, 'DELETE', { id });

    expect(deleted).toMatchObject({ status: 200, body: { success: true } });
    expect(getUnitRepository().getById(id)).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining(id), failure);
    clean.mockRestore();
    log.mockRestore();
  });
});
