import type { NextApiRequest, NextApiResponse } from 'next';

import fs from 'fs';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import path from 'path';

import itemsHandler from '@/pages/api/vault/folders/[id]/items';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

/** Deletes a test database file with its WAL and SHM files. */
function removeTestDb(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

/** Opens a new, migrated database at `dbPath` as the app's database. */
export function openTestDb(dbPath: string): void {
  removeTestDb(dbPath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  resetSQLiteService();
  getSQLiteService({ path: dbPath }).initialize();
}

export function closeTestDb(dbPath: string): void {
  resetSQLiteService();
  removeTestDb(dbPath);
}

/** Runs a route and returns its status and JSON body. */
export async function call(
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

/** The ids of the items in a folder, through the folder-items route. */
export async function itemIds(id: string): Promise<string[]> {
  const listed = await call(itemsHandler, 'GET', { id });
  return (listed.body.items as Array<{ itemId: string }>).map(
    (item) => item.itemId,
  );
}
