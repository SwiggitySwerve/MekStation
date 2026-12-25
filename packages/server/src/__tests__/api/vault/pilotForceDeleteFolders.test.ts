/**
 * Deleting a pilot or a force takes it out of its folders, against a real
 * SQLite database: the pilot, force, folder and folder-item routes together.
 */

import forcesHandler from '@/pages/api/forces';
import forceHandler from '@/pages/api/forces/[id]';
import pilotsHandler from '@/pages/api/pilots';
import pilotHandler from '@/pages/api/pilots/[id]';
import foldersHandler from '@/pages/api/vault/folders';
import itemsHandler from '@/pages/api/vault/folders/[id]/items';
import { getVaultService } from '@/services/vault/VaultService';
import { ForceType } from '@/types/force';
import { logger } from '@/utils/logger';

import {
  call,
  closeTestDb,
  itemIds,
  openTestDb,
} from '../databaseRoutes.test-helpers';

const TEST_DB_PATH = './data/test-pilot-force-delete-folders.db';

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

beforeAll(() => {
  openTestDb(TEST_DB_PATH);
});

afterAll(() => {
  closeTestDb(TEST_DB_PATH);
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
