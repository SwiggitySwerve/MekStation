/**
 * Deleting a pilot or a force takes it out of its folders, against a real
 * SQLite database: the pilot, force, folder and folder-item routes together.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import fs from 'fs';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import path from 'path';

import forcesHandler from '@/pages/api/forces';
import forceHandler from '@/pages/api/forces/[id]';
import pilotsHandler from '@/pages/api/pilots';
import pilotHandler from '@/pages/api/pilots/[id]';
import foldersHandler from '@/pages/api/vault/folders';
import itemsHandler from '@/pages/api/vault/folders/[id]/items';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getVaultService } from '@/services/vault/VaultService';
import { ForceType } from '@/types/force';
import { logger } from '@/utils/logger';

const TEST_DB_PATH = './data/test-pilot-force-delete-folders.db';

function removeTestDb(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

async function call(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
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

const KINDS = [
  {
    kind: 'pilot',
    handler: pilotHandler,
    create: async (name: string): Promise<string> =>
      (
        await call(
          pilotsHandler,
          'POST',
          {},
          {
            mode: 'random',
            identity: { name },
          },
        )
      ).body.id as string,
  },
  {
    kind: 'force',
    handler: forceHandler,
    create: async (name: string): Promise<string> =>
      (
        await call(
          forcesHandler,
          'POST',
          {},
          {
            name,
            forceType: ForceType.Lance,
          },
        )
      ).body.id as string,
  },
] as const;

async function createFolderHolding(
  name: string,
  itemType: string,
  itemIds: readonly string[],
): Promise<string> {
  const created = await call(foldersHandler, 'POST', {}, { name });
  const { id } = created.body.folder as { id: string };
  const added = await call(
    itemsHandler,
    'POST',
    { id },
    { items: itemIds.map((itemId) => ({ itemId, itemType })) },
  );
  expect(added.body).toMatchObject({ added: itemIds.length, failed: 0 });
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
  getSQLiteService({ path: TEST_DB_PATH }).initialize();
});

afterAll(() => {
  resetSQLiteService();
  removeTestDb();
});

describe.each(KINDS)(
  'deleting a $kind and folders',
  ({ kind, handler, create }) => {
    it('takes it out of every folder and leaves the others', async () => {
      const gone = await create(`Gone ${kind}`);
      const kept = await create(`Kept ${kind}`);
      const first = await createFolderHolding(`${kind} one`, kind, [
        gone,
        kept,
      ]);
      const second = await createFolderHolding(`${kind} two`, kind, [gone]);
      expect((await itemIds(first)).sort()).toEqual([gone, kept].sort());

      const deleted = await call(handler, 'DELETE', { id: gone });

      expect(deleted.status).toBe(200);
      expect(await itemIds(first)).toEqual([kept]);
      expect(await itemIds(second)).toEqual([]);
      expect((await getVaultService().getFolder(second))?.itemCount).toBe(0);
    });

    it('still reports the deletion when the folders cannot be cleaned, and logs it', async () => {
      const id = await create(`Logged ${kind}`);
      const failure = new Error('folder table is locked');
      const clean = jest
        .spyOn(getVaultService(), 'removeItemFromAllFolders')
        .mockRejectedValueOnce(failure);
      const log = jest.spyOn(logger, 'error');

      const deleted = await call(handler, 'DELETE', { id });

      expect(deleted).toMatchObject({ status: 200, body: { success: true } });
      expect((await call(handler, 'GET', { id })).status).toBe(404);
      expect(log).toHaveBeenCalledWith(expect.stringContaining(id), failure);
      clean.mockRestore();
      log.mockRestore();
    });
  },
);
