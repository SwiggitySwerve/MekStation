/**
 * Optimistic compare-and-swap for custom unit overwrites, against a real
 * SQLite database: the repository with the PUT and revert routes.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import fs from 'fs';
import { createMocks } from 'node-mocks-http';
import path from 'path';

import handler from '@/pages/api/units/custom/[id]';
import revertHandler from '@/pages/api/units/custom/[id]/revert/[version]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { UnitErrorCode } from '@/types/persistence/UnitPersistence';

const TEST_DB_PATH = './data/test-custom-unit-cas.db';

function removeTestDb(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

function createUnit(armor: number): string {
  const created = getUnitRepository().create({
    chassis: 'Marauder',
    variant: 'MAD-CAS',
    data: { chassis: 'Marauder', variant: 'MAD-CAS', tonnage: 75, armor },
  });
  if (!created.success) throw new Error(created.error.message);
  return created.data.id;
}

function storedArmor(id: string): unknown {
  const unit = getUnitRepository().getById(id);
  if (!unit) throw new Error(`missing ${id}`);
  return (JSON.parse(unit.data) as { armor?: unknown }).armor;
}

function historyOf(id: string): unknown[] {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      'SELECT version, data FROM unit_versions WHERE unit_id = ? ORDER BY version',
    )
    .all(id);
}

function edit(armor: number) {
  return { chassis: 'Marauder', variant: 'MAD-CAS', tonnage: 75, armor };
}

async function put(id: string, body: Record<string, unknown>) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id },
    body,
  });
  await handler(req, res);
  return {
    status: res._getStatusCode(),
    body: JSON.parse(res._getData() as string) as Record<string, unknown>,
  };
}

beforeEach(() => {
  removeTestDb();
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: TEST_DB_PATH }).initialize();
});

afterEach(() => {
  resetSQLiteService();
  resetUnitRepository();
  removeTestDb();
});

describe('UnitRepository.update baseVersion CAS', () => {
  it('writes and increments the version when baseVersion matches', () => {
    const id = createUnit(100);
    expect(
      getUnitRepository().update(id, { data: edit(110), baseVersion: 1 }),
    ).toEqual({ success: true, data: { id, version: 2 } });
    expect(
      getUnitRepository().update(id, { data: edit(120), baseVersion: 2 }),
    ).toEqual({ success: true, data: { id, version: 3 } });
    expect(getUnitRepository().getById(id)?.currentVersion).toBe(3);
    expect(storedArmor(id)).toBe(120);
  });

  it('refuses a stale baseVersion with the current version and writes nothing', () => {
    const id = createUnit(100);
    expect(getUnitRepository().update(id, { data: edit(110) }).success).toBe(
      true,
    );
    const before = getUnitRepository().getById(id);
    const history = historyOf(id);

    expect(
      getUnitRepository().update(id, { data: edit(999), baseVersion: 1 }),
    ).toEqual({
      success: false,
      error: {
        message: expect.stringContaining('version 2'),
        errorCode: UnitErrorCode.VERSION_CONFLICT,
        currentVersion: 2,
      },
    });
    expect(getUnitRepository().getById(id)).toEqual(before);
    expect(historyOf(id)).toEqual(history);
  });

  it('refuses a baseVersion ahead of the stored version', () => {
    const id = createUnit(100);
    expect(
      getUnitRepository().update(id, { data: edit(999), baseVersion: 5 }),
    ).toMatchObject({
      success: false,
      error: { errorCode: UnitErrorCode.VERSION_CONFLICT, currentVersion: 1 },
    });
    expect(storedArmor(id)).toBe(100);
    expect(historyOf(id)).toHaveLength(1);
  });

  it('refuses when the row moved between the read and the write', () => {
    const id = createUnit(100);
    const repository = getUnitRepository();
    const staleRead = repository.getById(id);
    // Another connection commits v2 after this update read v1.
    expect(repository.update(id, { data: edit(150) }).success).toBe(true);
    jest.spyOn(repository, 'getById').mockReturnValueOnce(staleRead);

    expect(
      repository.update(id, { data: edit(999), baseVersion: 1 }),
    ).toMatchObject({
      success: false,
      error: { errorCode: UnitErrorCode.VERSION_CONFLICT, currentVersion: 2 },
    });
    expect(storedArmor(id)).toBe(150);
    expect(historyOf(id)).toHaveLength(2);
  });

  it('keeps last-writer-wins when baseVersion is omitted', () => {
    const id = createUnit(100);
    expect(getUnitRepository().update(id, { data: edit(110) })).toEqual({
      success: true,
      data: { id, version: 2 },
    });
    expect(getUnitRepository().update(id, { data: edit(120) })).toEqual({
      success: true,
      data: { id, version: 3 },
    });
    expect(storedArmor(id)).toBe(120);
  });
});

describe('PUT /api/units/custom/:id baseVersion CAS', () => {
  it('lets the first of two tabs win and refuses the stale second tab with 409', async () => {
    const id = createUnit(100);
    // Both tabs loaded v1.
    const tabA = await put(id, { data: edit(150), baseVersion: 1 });
    expect(tabA).toEqual({
      status: 200,
      body: { success: true, data: { id, version: 2 } },
    });

    const tabB = await put(id, { data: edit(50), baseVersion: 1 });
    expect(tabB.status).toBe(409);
    expect(tabB.body).toMatchObject({
      success: false,
      kind: 'conflict',
      currentVersion: 2,
      error: { errorCode: UnitErrorCode.VERSION_CONFLICT, currentVersion: 2 },
    });

    expect(getUnitRepository().getById(id)?.currentVersion).toBe(2);
    expect(storedArmor(id)).toBe(150);
    expect(historyOf(id)).toHaveLength(2);
  });

  it('accepts the stale tab once it rebases on the current version', async () => {
    const id = createUnit(100);
    await put(id, { data: edit(150), baseVersion: 1 });
    expect(await put(id, { data: edit(50), baseVersion: 2 })).toEqual({
      status: 200,
      body: { success: true, data: { id, version: 3 } },
    });
    expect(storedArmor(id)).toBe(50);
  });

  it('keeps a PUT without baseVersion working for existing callers', async () => {
    const id = createUnit(100);
    expect(await put(id, { data: edit(150) })).toEqual({
      status: 200,
      body: { success: true, data: { id, version: 2 } },
    });
  });

  it.each([['2'], [0], [-1], [1.5], [null], [Number.MAX_SAFE_INTEGER + 1]])(
    'rejects a malformed baseVersion %p with 400 and writes nothing',
    async (baseVersion) => {
      const id = createUnit(100);
      const result = await put(id, { data: edit(150), baseVersion });
      expect(result.status).toBe(400);
      expect(result.body).toMatchObject({
        success: false,
        error: { errorCode: UnitErrorCode.VALIDATION_ERROR },
      });
      expect(getUnitRepository().getById(id)?.currentVersion).toBe(1);
      expect(storedArmor(id)).toBe(100);
    },
  );
});

describe('POST /api/units/custom/:id/revert/:version baseVersion CAS', () => {
  async function restoreFirst(id: string, body: Record<string, unknown>) {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      query: { id, version: '1' },
      body,
    });
    await revertHandler(req, res);
    return {
      status: res._getStatusCode(),
      body: JSON.parse(res._getData() as string) as Record<string, unknown>,
    };
  }

  /** A design whose page was opened at version 2 and then saved elsewhere. */
  async function savedSinceOpened(): Promise<string> {
    const id = createUnit(100);
    await put(id, { data: edit(150), baseVersion: 1 });
    await put(id, { data: edit(175), baseVersion: 2 });
    return id;
  }

  it('answers a stale restore with 409 and changes nothing', async () => {
    const id = await savedSinceOpened();
    const before = getUnitRepository().getById(id);
    const history = historyOf(id);

    const result = await restoreFirst(id, { baseVersion: 2 });

    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({
      success: false,
      kind: 'conflict',
      currentVersion: 3,
      error: { errorCode: UnitErrorCode.VERSION_CONFLICT, currentVersion: 3 },
    });
    expect(getUnitRepository().getById(id)).toEqual(before);
    expect(historyOf(id)).toEqual(history);
  });

  it.each([
    ['the current baseVersion', { baseVersion: 3 }],
    ['no baseVersion, as a save without one does', {}],
  ])('restores with %s', async (_name, body) => {
    const id = await savedSinceOpened();

    expect(await restoreFirst(id, body)).toEqual({
      status: 200,
      body: { success: true, data: { id, version: 4 } },
    });
    expect(storedArmor(id)).toBe(100);
  });

  it('rejects a malformed baseVersion with 400 and writes nothing', async () => {
    const id = await savedSinceOpened();

    const result = await restoreFirst(id, { baseVersion: '3' });

    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({
      error: { errorCode: UnitErrorCode.VALIDATION_ERROR },
    });
    expect(historyOf(id)).toHaveLength(3);
  });
});
