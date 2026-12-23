/**
 * Path validation, standalone database sidecar checks, and single-call work
 * bounds for the offline SQLite copy boundary.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import fs, {
  linkSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SqliteCopyErrorCode } from '@/services/persistence/cutover/sqlite';
import {
  checkStandaloneDatabase,
  sourceFiles,
} from '@/services/persistence/cutover/sqlite/sqliteCopyFiles';
import {
  assertExplicitPath,
  checkCopyPath,
} from '@/services/persistence/cutover/sqlite/sqliteCopyPaths';

describe('sqliteCopyPaths and checkStandaloneDatabase', () => {
  let dir: string;
  let dbFile: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'mek-sqlite-paths-'));
    dbFile = path.join(dir, 'stage', 'campaign.db');
    mkdirSync(path.dirname(dbFile), { recursive: true });
    writeFileSync(dbFile, 'placeholder');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('resolves realpath at most once for the target inside one assertExplicitPath call', () => {
    const prevDb = process.env.DATABASE_PATH;
    const prevMp = process.env.MULTIPLAYER_DB_PATH;
    const otherLiveA = path.join(dir, 'other-live-a.db');
    const otherLiveB = path.join(dir, 'other-live-b.db');
    process.env.DATABASE_PATH = otherLiveA;
    process.env.MULTIPLAYER_DB_PATH = otherLiveB;
    try {
      const realpathSpy = jest.spyOn(fs.realpathSync, 'native');
      assertExplicitPath(dbFile, 'source');
      const targetCalls = realpathSpy.mock.calls.filter(
        ([arg]) => path.resolve(String(arg)) === path.resolve(dbFile),
      );
      expect(targetCalls.length).toBeLessThanOrEqual(1);
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_PATH;
      else process.env.DATABASE_PATH = prevDb;
      if (prevMp === undefined) delete process.env.MULTIPLAYER_DB_PATH;
      else process.env.MULTIPLAYER_DB_PATH = prevMp;
    }
  });

  it('skips realpathSync.native on missing sidecars and avoids repeated ancestor walks in checkStandaloneDatabase', () => {
    const missingWal = `${dbFile}-wal`;
    const realpathSpy = jest.spyOn(fs.realpathSync, 'native');
    const lstatSpy = jest.spyOn(fs, 'lstatSync');

    expect(checkCopyPath(missingWal, 'file', true)).toBeUndefined();
    const missingTargetRealpathCalls = realpathSpy.mock.calls.filter(
      ([arg]) => path.resolve(String(arg)) === path.resolve(missingWal),
    );
    expect(missingTargetRealpathCalls).toHaveLength(0);

    realpathSpy.mockClear();
    lstatSpy.mockClear();

    const details = checkStandaloneDatabase(dbFile);
    expect(details.isFile()).toBe(true);

    const sidecarRealpathCalls = realpathSpy.mock.calls.filter(([arg]) => {
      const resolved = path.resolve(String(arg));
      return (
        resolved === path.resolve(`${dbFile}-wal`) ||
        resolved === path.resolve(`${dbFile}-shm`) ||
        resolved === path.resolve(`${dbFile}-journal`)
      );
    });
    expect(sidecarRealpathCalls).toHaveLength(0);

    const parentDir = path.dirname(path.resolve(dbFile));
    const parentLstatCalls = lstatSpy.mock.calls.filter(
      ([arg]) => path.resolve(String(arg)) === parentDir,
    );
    expect(parentLstatCalls).toHaveLength(1);
  });

  it('detects hardlinks, unexpected sidecars, live env changes, and junctions freshly on every call with no cross-call cache', async () => {
    // Baseline call succeeds.
    expect(checkStandaloneDatabase(dbFile).isFile()).toBe(true);
    expect(await sourceFiles(dbFile)).toEqual([{ role: 'main', path: dbFile }]);

    // Dynamic env change is refused immediately on the next call.
    const prevMp = process.env.MULTIPLAYER_DB_PATH;
    process.env.MULTIPLAYER_DB_PATH = `${dbFile}-wal`;
    try {
      expect(() => checkStandaloneDatabase(dbFile)).toThrow(
        expect.objectContaining({ code: SqliteCopyErrorCode.RefusedPath }),
      );
    } finally {
      if (prevMp === undefined) delete process.env.MULTIPLAYER_DB_PATH;
      else process.env.MULTIPLAYER_DB_PATH = prevMp;
    }

    // Unexpected sidecars (regular file and hardlink) are refused.
    for (const suffix of ['-wal', '-shm', '-journal']) {
      const sidecar = dbFile + suffix;
      writeFileSync(sidecar, 'sidecar-bytes');
      expect(() => checkStandaloneDatabase(dbFile)).toThrow(/sidecar/i);
      rmSync(sidecar, { force: true });
    }

    // Hardlink on the main file is refused.
    const alias = path.join(dir, 'hardlink-alias.db');
    linkSync(dbFile, alias);
    expect(() => checkStandaloneDatabase(dbFile)).toThrow(/link/i);
    rmSync(alias, { force: true });
    expect(checkStandaloneDatabase(dbFile).isFile()).toBe(true);

    // Replacing parent directory with a junction after a prior passing call is refused immediately.
    const stageDir = path.dirname(dbFile);
    const elsewhere = path.join(dir, 'elsewhere');
    renameSync(stageDir, elsewhere);
    symlinkSync(elsewhere, stageDir, 'junction');
    expect(() => checkCopyPath(dbFile, 'file')).toThrow(/link/i);
    expect(() => checkStandaloneDatabase(dbFile)).toThrow(/link/i);
    await expect(sourceFiles(dbFile)).rejects.toThrow(/link/i);
  });
});
