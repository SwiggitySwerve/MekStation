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
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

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
