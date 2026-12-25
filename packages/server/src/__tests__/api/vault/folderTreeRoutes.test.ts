/**
 * Folders inside folders, through the folder routes against a real SQLite
 * database: making, moving, refused moves and deleting.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import fs from 'fs';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import path from 'path';

import foldersHandler from '@/pages/api/vault/folders';
import folderHandler from '@/pages/api/vault/folders/[id]';
import itemsHandler from '@/pages/api/vault/folders/[id]/items';
import shareHandler from '@/pages/api/vault/folders/[id]/share';
import bulkHandler from '@/pages/api/vault/permissions/bulk';
import publicHandler from '@/pages/api/vault/public';
import versionsHandler from '@/pages/api/vault/versions';
import versionHandler from '@/pages/api/vault/versions/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getPermissionService } from '@/services/vault/PermissionService';
import { getVaultService } from '@/services/vault/VaultService';
import { getVersionHistoryService } from '@/services/vault/VersionHistoryService';

const TEST_DB_PATH = './data/test-folder-tree-routes.db';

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

async function make(name: string, parentId?: string): Promise<string> {
  const made = await call(
    foldersHandler,
    'POST',
    {},
    {
      name,
      parentId,
    },
  );
  expect(made.status).toBe(201);
  return (made.body.folder as { id: string }).id;
}

const move = (id: string, parentId: string | null) =>
  call(folderHandler, 'PATCH', { id }, { parentId });

async function parentOf(id: string): Promise<unknown> {
  const got = await call(folderHandler, 'GET', { id });
  return (got.body.folder as { parentId: unknown }).parentId;
}

async function itemIds(id: string): Promise<string[]> {
  const listed = await call(itemsHandler, 'GET', { id });
  return (listed.body.items as Array<{ itemId: string }>).map(
    (item) => item.itemId,
  );
}

const folderCount = async (): Promise<number> =>
  (await call(foldersHandler, 'GET')).body.total as number;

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

describe('folders inside folders', () => {
  it('makes three levels and moves a folder to another parent and to the top', async () => {
    const company = await make('Company');
    const lance = await make('Lance', company);
    const scouts = await make('Scouts', lance);
    expect(await parentOf(scouts)).toBe(lance);

    expect((await move(scouts, company)).status).toBe(200);
    expect(await parentOf(scouts)).toBe(company);
    expect((await move(scouts, null)).status).toBe(200);
    expect(await parentOf(scouts)).toBeNull();
  });

  it('refuses to move a folder into itself or a folder inside it', async () => {
    const top = await make('Top');
    const middle = await make('Middle', top);
    const bottom = await make('Bottom', middle);

    for (const target of [top, middle, bottom]) {
      expect(await move(top, target)).toEqual({
        status: 400,
        body: { error: 'Cannot move folder (circular reference detected)' },
      });
    }
    expect(await parentOf(top)).toBeNull();
    expect(await parentOf(middle)).toBe(top);
  });

  it.each(['folder-nowhere', ''])(
    'refuses the unknown parent "%s" for a new folder and for a move',
    async (parentId) => {
      const lone = await make(`Lone ${parentId}`);
      const before = await folderCount();
      const refused = {
        status: 400,
        body: { error: 'Parent folder not found' },
      };

      expect(
        await call(foldersHandler, 'POST', {}, { name: 'Lost', parentId }),
      ).toEqual(refused);
      expect(await move(lone, parentId)).toEqual(refused);
      expect(await folderCount()).toBe(before);
      expect(await parentOf(lone)).toBeNull();
    },
  );

  it('moves folders up on delete and keeps what is filed in them', async () => {
    const outer = await make('Outer');
    const gone = await make('Gone', outer);
    const inner = await make('Inner', gone);
    await call(
      itemsHandler,
      'POST',
      { id: inner },
      {
        items: [{ itemId: 'atlas', itemType: 'unit' }],
      },
    );

    expect((await call(folderHandler, 'DELETE', { id: gone })).status).toBe(
      200,
    );

    expect(await parentOf(inner)).toBe(outer);
    expect(await itemIds(inner)).toEqual(['atlas']);
  });
});

describe('a refused folder change', () => {
  const nameOf = async (id: string) =>
    (
      (await call(folderHandler, 'GET', { id })).body.folder as {
        name: string;
      }
    ).name;

  it.each([
    ['a missing parent', () => 'missing'],
    ['itself as parent', (id: string) => id],
  ])('saves no new name with %s', async (_label, parent) => {
    const id = await make('Before');

    const refused = await call(
      folderHandler,
      'PATCH',
      { id },
      { name: 'After', description: 'New', parentId: parent(id) },
    );

    expect(refused.status).toBe(400);
    expect(await nameOf(id)).toBe('Before');
  });
});

describe('contact levels in bulk sharing', () => {
  it.each(['share_folder_with_contacts', 'share_category_with_contacts'])(
    'refuses an unknown level in %s and marks nothing shared',
    async (operation) => {
      const folderId = await make('Levels');

      const answer = await call(
        bulkHandler,
        'POST',
        {},
        {
          operation,
          folderId,
          category: 'units',
          contacts: [{ friendCode: 'ABCD-EFGH', level: 'owner' }],
        },
      );

      expect(answer.status).toBe(400);
      const folder = await call(folderHandler, 'GET', { id: folderId });
      expect(folder.body.folder).toMatchObject({ isShared: false });
    },
  );
});

// No stack frames, so a failing run stays readable.
const diskGone = () =>
  Object.assign(new Error('disk gone'), { stack: 'Error: disk gone' });

describe('a grant that could not be stored in bulk sharing', () => {
  it.each(['share_folder_with_contacts', 'share_category_with_contacts'])(
    'is counted as failed by %s',
    async (operation) => {
      const folderId = await make('Unstored');
      const spy = jest
        .spyOn(getPermissionService(), 'grant')
        .mockResolvedValue({ success: false, error: 'disk full' });

      const answer = await call(
        bulkHandler,
        'POST',
        {},
        {
          operation,
          folderId,
          category: 'units',
          contacts: [{ friendCode: 'ABCD-EFGH', level: 'read' }],
        },
      );
      spy.mockRestore();

      expect(answer.body.results).toEqual({ success: 0, failed: 1 });
    },
  );

  it.each([
    [{ contacts: [{ friendCode: 'ABCD-EFGH', level: 'read' }] }, 200],
    [{ contactFriendCode: 'ABCD-EFGH', level: 'read' }, 500],
  ])(
    'is not reported as shared by the folder route: %j',
    async (body, status) => {
      const id = await make('Unstored');
      const spy = jest
        .spyOn(getPermissionService(), 'grant')
        .mockResolvedValue({ success: false, error: 'disk full' });

      const answer = await call(shareHandler, 'POST', { id }, body);
      spy.mockRestore();

      expect(answer.status).toBe(status);
      expect(answer.body).toEqual(
        status === 200
          ? { success: true, shared: 0, failed: 1 }
          : { error: 'The folder could not be shared' },
      );
    },
  );
});

describe('a failure inside a vault route', () => {
  const vault = () => getVaultService();
  const versions = () => getVersionHistoryService();

  it.each([
    ['folder', folderHandler, { id: 'x' }, vault, 'getFolder'],
    ['folders', foldersHandler, {}, vault, 'getAllFolders'],
    ['public', publicHandler, {}, vault, null],
    [
      'versions',
      versionsHandler,
      { itemId: 'x', contentType: 'unit' },
      versions,
      null,
    ],
    ['version', versionHandler, { id: 'x' }, versions, null],
  ])(
    'is answered as a JSON error by the %s route',
    async (_label, handler, query, service, method) => {
      const target = service() as unknown as Record<string, unknown>;
      // Every method of the service rejects, whichever the route calls.
      const names = method ? [method] : Object.keys(target);
      const spies = names
        .filter((name) => typeof target[name] === 'function')
        .map((name) =>
          jest
            .spyOn(target as Record<string, () => Promise<never>>, name)
            .mockRejectedValue(diskGone()),
        );

      const answer = await call(
        handler,
        'GET',
        query as Record<string, string>,
      );
      spies.forEach((spy) => spy.mockRestore());

      expect(answer.status).toBe(500);
      expect(answer.body.error).toBeDefined();
    },
  );

  // These two look the folder up first, so the call after that one fails.
  it.each([
    ['items', itemsHandler, 'getFolderItems'],
    ['share', shareHandler, 'getFolderWithPermissions'],
  ] as const)(
    'is answered as a JSON error by the %s route',
    async (_label, handler, method) => {
      const id = await make('Listed');
      const spy = jest.spyOn(vault(), method).mockRejectedValue(diskGone());

      const answer = await call(handler, 'GET', { id });
      spy.mockRestore();

      expect(answer.status).toBe(500);
      expect(answer.body.error).toBeDefined();
    },
  );

  it('is answered as a JSON error by the bulk route', async () => {
    const spy = jest
      .spyOn(vault(), 'revokeAllForContact')
      .mockRejectedValue(diskGone());

    const answer = await call(
      bulkHandler,
      'POST',
      {},
      { operation: 'revoke_all_for_contact', contactFriendCode: 'ABCD-EFGH' },
    );
    spy.mockRestore();

    expect(answer.status).toBe(500);
    expect(answer.body.error).toBeDefined();
  });
});
