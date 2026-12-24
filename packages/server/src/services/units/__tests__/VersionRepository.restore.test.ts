/**
 * Restoring a saved design against a real database: it adds a version and never
 * loses the one that was current.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';

describe('VersionRepository restore', () => {
  let directory: string;
  let databasePath: string;

  function open(maxVersionHistory: number): void {
    getSQLiteService({
      path: databasePath,
      maxVersionHistory,
    }).initialize();
  }

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-restore-'));
    databasePath = path.join(directory, 'units.sqlite');
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  /** One design with versions 1..count, each with its own tonnage. */
  function saveVersions(count: number): string {
    const created = getUnitRepository().create({
      chassis: 'Restore',
      variant: 'A',
      data: { chassis: 'Restore', tonnage: 25 },
    });
    if (!created.success) throw new Error(created.error.message);
    const { id } = created.data;
    for (let version = 2; version <= count; version += 1) {
      const saved = getUnitRepository().update(id, {
        data: { chassis: 'Restore', tonnage: 20 + version * 5 },
      });
      if (!saved.success) throw new Error(saved.error.message);
    }
    return id;
  }

  const read = (id: string, version: number) =>
    getVersionRepository().getVersion(id, version)?.data;
  const kept = (id: string) =>
    getVersionRepository()
      .getVersionHistory(id)
      .map((entry) => entry.version);

  it.each([
    ['below the history limit', 50, [4, 3, 2, 1]],
    ['with the history full', 3, [4, 3, 2]],
    ['with a history limit of one', 1, [4, 3]],
  ])(
    'restores version 1 of 3 as version 4 and keeps version 3, %s',
    (_name, limit, expected) => {
      open(50);
      const id = saveVersions(3);
      const first = read(id, 1);
      const third = read(id, 3);
      resetSQLiteService();
      open(limit);

      expect(getVersionRepository().revert(id, 1)).toEqual({
        success: true,
        data: { id, version: 4 },
      });

      expect(read(id, 4)).toBe(first);
      expect(read(id, 3)).toBe(third);
      expect(getUnitRepository().getById(id)).toMatchObject({
        currentVersion: 4,
        data: first,
        tonnage: 25,
      });
      expect(kept(id)).toEqual(expected);
    },
  );

  it('loses nothing over two restores in a row on a full history', () => {
    open(3);
    const id = saveVersions(3);
    const first = read(id, 1);
    const third = read(id, 3);

    expect(getVersionRepository().revert(id, 1).success).toBe(true);
    expect(getVersionRepository().revert(id, 3).success).toBe(true);

    expect(kept(id)).toEqual([5, 4, 3]);
    expect(read(id, 5)).toBe(third);
    expect(read(id, 4)).toBe(first);
    expect(read(id, 3)).toBe(third);
    expect(getUnitRepository().getById(id)?.data).toBe(third);
  });

  it('refuses a restore from a version that is no longer current', () => {
    open(50);
    const id = saveVersions(3);
    const third = read(id, 3);

    expect(getVersionRepository().revert(id, 1, undefined, 2)).toMatchObject({
      success: false,
      error: { errorCode: 'VERSION_CONFLICT', currentVersion: 3 },
    });
    expect(kept(id)).toEqual([3, 2, 1]);
    expect(getUnitRepository().getById(id)).toMatchObject({
      currentVersion: 3,
      data: third,
    });
  });

  it.each([
    ['the current base version', 3],
    ['no base version', undefined],
  ])('restores with %s', (_name, baseVersion) => {
    open(50);
    const id = saveVersions(3);

    expect(
      getVersionRepository().revert(id, 1, undefined, baseVersion),
    ).toEqual({ success: true, data: { id, version: 4 } });
  });

  it('refuses a base version that is not a version number', () => {
    open(50);
    const id = saveVersions(3);

    expect(getVersionRepository().revert(id, 1, undefined, 0)).toMatchObject({
      success: false,
      error: { errorCode: 'VALIDATION_ERROR' },
    });
    expect(kept(id)).toEqual([3, 2, 1]);
  });

  it('holds the write lock from reading the current version', () => {
    open(50);
    const id = saveVersions(3);
    const other = new Database(databasePath, { timeout: 0 });
    const repository = getUnitRepository();
    const allowed = repository.checkUpdateAllowed;
    let otherWriter: unknown = 'was free to write';
    jest
      .spyOn(repository, 'checkUpdateAllowed')
      .mockImplementation((current, data) => {
        try {
          other.exec('BEGIN IMMEDIATE; ROLLBACK');
        } catch (error) {
          otherWriter = (error as { code?: string }).code;
        }
        return allowed(current, data);
      });
    try {
      expect(getVersionRepository().revert(id, 1).success).toBe(true);
    } finally {
      other.close();
    }
    expect(otherWriter).toBe('SQLITE_BUSY');
  });
});
