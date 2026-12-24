/**
 * Deleting a saved design takes it out of its folders, against a real SQLite
 * database: the unit, folder and folder-item routes together.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import fs from 'fs';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import path from 'path';

import unitHandler from '@/pages/api/units/custom/[id]';
import foldersHandler from '@/pages/api/vault/folders';
import itemsHandler from '@/pages/api/vault/folders/[id]/items';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { getVaultService } from '@/services/vault/VaultService';
import { logger } from '@/utils/logger';

const TEST_DB_PATH = './data/test-custom-unit-delete-folders.db';

function removeTestDb(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

async function call(
  handler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>,
  method: RequestMethod,
  query: Record<string, string> = {},
  body?: Record<string, unknown>,
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query,
    body,
  });
  await handler(req, res);
  return {
    status: res._getStatusCode(),
    body: JSON.parse(res._getData() as string) as Record<string, unknown>,
  };
}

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

async function itemIds(folderId: string): Promise<string[]> {
  const listed = await call(itemsHandler, 'GET', { id: folderId });
  return (listed.body.items as Array<{ itemId: string }>).map(
    (item) => item.itemId,
  );
}

beforeAll(() => {
  removeTestDb();
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: TEST_DB_PATH }).initialize();
});

afterAll(() => {
  resetSQLiteService();
  resetUnitRepository();
  removeTestDb();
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
