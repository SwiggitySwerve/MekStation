/**
 * Per-attempt verified immutable snapshot inventory reuse and tamper resistance
 * for `verifySqliteCopyRun`, `restoreSqliteCopyRun`, and `createSqliteStagingCopy`.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import {
  linkSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  SqliteCopyErrorCode,
  createSqliteCopyRun,
  createSqliteStagingCopy,
  createSqliteVerificationScope,
  restoreSqliteCopyRun,
  verifySqliteCopyRun,
  type ISqliteCopyRunResult,
  type ISqliteVerificationScope,
} from '@/services/persistence/cutover/sqlite';
import { sealManifest } from '@/services/persistence/cutover/sqlite/sqliteCopyManifest';

import {
  buildRepresentativeStores,
  type IRepresentativeStores,
} from './representativeStores';

function flipBytePreservingMetadata(file: string, offsetFromEnd: number): void {
  const before = statSync(file);
  const bytes = readFileSync(file);
  const at = bytes.length - offsetFromEnd;
  bytes[at] = bytes[at] ^ 0xff;
  writeFileSync(file, bytes);
  utimesSync(file, before.atime, before.mtime);
}

function countIntegrityChecks(): { count: () => number; restore: () => void } {
  let calls = 0;
  const orig = Database.prototype.prepare;
  const spy = jest
    .spyOn(Database.prototype, 'prepare')
    .mockImplementation(function (this: Database.Database, source: string) {
      if (source === 'PRAGMA main.integrity_check') {
        calls += 1;
      }
      return orig.call(this, source);
    });
  return {
    count: () => calls,
    restore: () => spy.mockRestore(),
  };
}

describe('createSqliteVerificationScope', () => {
  let dir: string;
  let stores: IRepresentativeStores;
  let run: ISqliteCopyRunResult;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'mek-sqlite-scope-'));
    stores = await buildRepresentativeStores(dir);
    run = await createSqliteCopyRun({
      sources: [
        { label: 'campaign', path: stores.campaignPath },
        { label: 'match', path: stores.matchPath },
      ],
      destinationDir: path.join(dir, 'copies'),
      quiescence: { writersStopped: true },
    });
    stores.close();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    stores.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('preserves standalone defaults with no process-global cache and requires expectedRunHash for reuse', async () => {
    const tracker = countIntegrityChecks();
    try {
      // Standalone calls without a scope always re-inventory every snapshot (2 DBs x 2 calls = 4).
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
          })
        ).ok,
      ).toBe(true);
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
          })
        ).ok,
      ).toBe(true);
      expect(tracker.count()).toBe(4);

      // A scope without expectedRunHash never skips reinventory.
      const scopeA = createSqliteVerificationScope();
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            verificationScope: scopeA,
          })
        ).ok,
      ).toBe(true);
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            verificationScope: scopeA,
          })
        ).ok,
      ).toBe(true);
      expect(tracker.count()).toBe(8);

      // With expectedRunHash, first call proves (2) and second call reuses (0).
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
            verificationScope: scopeA,
          })
        ).ok,
      ).toBe(true);
      expect(tracker.count()).toBe(10);
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
            verificationScope: scopeA,
          })
        ).ok,
      ).toBe(true);
      expect(tracker.count()).toBe(10);

      // A fresh scope starts empty (zero process-global cache).
      const scopeB = createSqliteVerificationScope();
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
            verificationScope: scopeB,
          })
        ).ok,
      ).toBe(true);
      expect(tracker.count()).toBe(12);
    } finally {
      tracker.restore();
    }
  });

  it('reuses backup snapshot proofs within an attempt while always re-inventorying restored and staged copies', async () => {
    const scope = createSqliteVerificationScope();
    const tracker = countIntegrityChecks();
    try {
      // Restore: 2 backup inventories (recorded in scope) + 2 restored-copy inventories = 4.
      const restored = await restoreSqliteCopyRun({
        runDir: run.runDir,
        targetDir: path.join(dir, 'restored'),
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(restored.databases.every((d) => d.differences.length === 0)).toBe(
        true,
      );
      expect(tracker.count()).toBe(4);

      // Stage: 0 backup inventories (reused via scope) + 2 staged-copy inventories = +2 (total 6).
      const staged = await createSqliteStagingCopy({
        runDir: run.runDir,
        stagingDir: path.join(dir, 'staged'),
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(Object.keys(staged.databases)).toEqual(['campaign', 'match']);
      expect(tracker.count()).toBe(6);

      // Three follow-up backup checks: 0 additional SQLite inventories (total stays 6).
      for (let i = 0; i < 3; i += 1) {
        const verified = await verifySqliteCopyRun({
          runDir: run.runDir,
          expectedRunHash: run.runHash,
          verificationScope: scope,
        });
        expect(verified.ok).toBe(true);
        expect(verified.runHash).toBe(run.runHash);
      }
      expect(tracker.count()).toBe(6);
    } finally {
      tracker.restore();
    }
  });

  it('refuses a forged non-instance verification scope', async () => {
    const forged = {
      kind: 'sqlite-verification-scope',
    } as ISqliteVerificationScope;
    const verified = await verifySqliteCopyRun({
      runDir: run.runDir,
      expectedRunHash: run.runHash,
      verificationScope: forged,
    });
    expect(verified.ok).toBe(false);
    expect(verified.problems.join('\n')).toMatch(/verification scope/i);
    await expect(
      restoreSqliteCopyRun({
        runDir: run.runDir,
        targetDir: path.join(dir, 'restored-forged'),
        expectedRunHash: run.runHash,
        verificationScope: forged,
      }),
    ).rejects.toMatchObject({ code: SqliteCopyErrorCode.RunInvalid });
  });

  it.each([
    [
      'snapshot (same size & mtime)',
      (r: ISqliteCopyRunResult) => r.manifest.databases[0].snapshot.file,
    ],
    [
      'retained original (same size & mtime)',
      (r: ISqliteCopyRunResult) => r.manifest.databases[1].originals[0].file,
    ],
    [
      'key list (same size & mtime)',
      (r: ISqliteCopyRunResult) => r.manifest.databases[0].keysFile.file,
    ],
  ])(
    'still detects a tampered %s even after the run was proven in the scope',
    async (_label, pick) => {
      const scope = createSqliteVerificationScope();
      const first = await verifySqliteCopyRun({
        runDir: run.runDir,
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(first.ok).toBe(true);

      const rel = pick(run);
      flipBytePreservingMetadata(path.join(run.runDir, rel), 4);

      const second = await verifySqliteCopyRun({
        runDir: run.runDir,
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(second.ok).toBe(false);
      expect(second.problems.join('\n')).toContain(rel);
    },
  );

  it.each([
    ['manifest.json', () => 'manifest.json'],
    [
      'snapshot',
      (r: ISqliteCopyRunResult) => r.manifest.databases[0].snapshot.file,
    ],
    [
      'key list',
      (r: ISqliteCopyRunResult) => r.manifest.databases[1].keysFile.file,
    ],
    [
      'retained original',
      (r: ISqliteCopyRunResult) => r.manifest.databases[0].originals[0].file,
    ],
  ])(
    'still detects a hardlink added to %s even after the run was proven in the scope',
    async (_label, pick) => {
      const scope = createSqliteVerificationScope();
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
            verificationScope: scope,
          })
        ).ok,
      ).toBe(true);

      linkSync(path.join(run.runDir, pick(run)), path.join(dir, 'hardlink'));

      const second = await verifySqliteCopyRun({
        runDir: run.runDir,
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(second.ok).toBe(false);
      expect(second.problems.join('\n')).toMatch(/link/i);
    },
  );

  it.each(['-wal', '-shm', '-journal'])(
    'still detects an unexpected %s sidecar on a proven snapshot',
    async (suffix) => {
      const scope = createSqliteVerificationScope();
      expect(
        (
          await verifySqliteCopyRun({
            runDir: run.runDir,
            expectedRunHash: run.runHash,
            verificationScope: scope,
          })
        ).ok,
      ).toBe(true);

      const snapshotPath = path.join(
        run.runDir,
        run.manifest.databases[0].snapshot.file,
      );
      writeFileSync(snapshotPath + suffix, 'rogue-sidecar');

      const second = await verifySqliteCopyRun({
        runDir: run.runDir,
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(second.ok).toBe(false);
      expect(second.problems.join('\n')).toMatch(/sidecar/i);
    },
  );

  it('still detects a junction-redirected runDir and a resealed manifest after proof', async () => {
    const scope = createSqliteVerificationScope();
    expect(
      (
        await verifySqliteCopyRun({
          runDir: run.runDir,
          expectedRunHash: run.runHash,
          verificationScope: scope,
        })
      ).ok,
    ).toBe(true);

    // Resealed manifest with different manifestHash is refused against expectedRunHash.
    const manifestPath = path.join(run.runDir, 'manifest.json');
    const rawManifest = readFileSync(manifestPath, 'utf8');
    const { manifestHash: _old, ...body } = JSON.parse(rawManifest);
    body.quiescence = { ...body.quiescence, note: 'resealed' };
    writeFileSync(manifestPath, JSON.stringify(sealManifest(body), null, 2));

    const resealedCheck = await verifySqliteCopyRun({
      runDir: run.runDir,
      expectedRunHash: run.runHash,
      verificationScope: scope,
    });
    expect(resealedCheck.ok).toBe(false);
    expect(resealedCheck.problems).toContain(
      'manifest hash differs from the expected run hash',
    );

    // Restore original manifest, then redirect runDir through a Windows junction.
    writeFileSync(manifestPath, rawManifest);
    const elsewhere = path.join(dir, 'elsewhere-run');
    renameSync(run.runDir, elsewhere);
    symlinkSync(elsewhere, run.runDir, 'junction');

    const junctionCheck = await verifySqliteCopyRun({
      runDir: run.runDir,
      expectedRunHash: run.runHash,
      verificationScope: scope,
    });
    expect(junctionCheck.ok).toBe(false);
    expect(junctionCheck.problems.join('\n')).toMatch(/link/i);
  });

  it('does not record any snapshot proof into the scope when another database in the run fails verification', async () => {
    const scope = createSqliteVerificationScope();
    const matchOrigPath = path.join(
      run.runDir,
      run.manifest.databases[1].originals[0].file,
    );
    const originalBytes = readFileSync(matchOrigPath);
    flipBytePreservingMetadata(matchOrigPath, 4);

    const tracker = countIntegrityChecks();
    try {
      const failed = await verifySqliteCopyRun({
        runDir: run.runDir,
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(failed.ok).toBe(false);
      // Both snapshots were inventoried (campaign + match), but match original failed so nothing was recorded.
      expect(tracker.count()).toBe(2);

      // Restore the tampered original bytes; the next call must still run full inventory for both DBs.
      writeFileSync(matchOrigPath, originalBytes);
      const recovered = await verifySqliteCopyRun({
        runDir: run.runDir,
        expectedRunHash: run.runHash,
        verificationScope: scope,
      });
      expect(recovered.ok).toBe(true);
      expect(tracker.count()).toBe(4);
    } finally {
      tracker.restore();
    }
  });
});
