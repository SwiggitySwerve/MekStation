/**
 * Staging and restoration from a verified copy run. Restoration goes to a
 * fresh location only, re-proves every table hash, key list and edge count
 * and refuses tampered snapshots, retained originals, manifests and key
 * lists. Interrupted staging or restoration never leaves a completed-looking
 * directory, and a transformed staging copy never affects restoration.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  SqliteCopyErrorCode,
  SqliteCopyStage,
  createSqliteCopyRun,
  createSqliteStagingCopy,
  restoreSqliteCopyRun,
  verifySqliteCopyRun,
  type ISqliteCopyRunResult,
} from '@/services/persistence/cutover/sqlite';

import {
  LATEST_DESIGN_ID,
  buildRepresentativeStores,
  type IRepresentativeStores,
} from './representativeStores';

function flipByte(file: string, offsetFromEnd: number): void {
  const bytes = readFileSync(file);
  const at = bytes.length - offsetFromEnd;
  bytes[at] = bytes[at] ^ 0xff;
  writeFileSync(file, bytes);
}

describe('staging and restoring a copy run', () => {
  let dir: string;
  let stores: IRepresentativeStores;
  let run: ISqliteCopyRunResult;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'mek-dbrestore-'));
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
    stores.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('restores both databases to a fresh location and proves every table', async () => {
    const targetDir = path.join(dir, 'restored');
    const restored = await restoreSqliteCopyRun({
      runDir: run.runDir,
      targetDir,
      expectedRunHash: run.runHash,
    });
    expect(restored.databases.map((d) => [d.label, d.differences])).toEqual([
      ['campaign', []],
      ['match', []],
    ]);
    expect(readdirSync(targetDir).sort()).toEqual([
      'campaign.db',
      'match.db',
      'restore.json',
    ]);
    const db = new Database(path.join(targetDir, 'campaign.db'), {
      readonly: true,
    });
    try {
      expect(
        db
          .prepare('SELECT COUNT(*) AS n FROM custom_units WHERE id = ?')
          .get(LATEST_DESIGN_ID),
      ).toEqual({ n: 1 });
    } finally {
      db.close();
    }
    // A second restore to the same place is refused, never merged.
    await expect(
      restoreSqliteCopyRun({ runDir: run.runDir, targetDir }),
    ).rejects.toMatchObject({ code: SqliteCopyErrorCode.TargetNotEmpty });
  });

  it('refuses to restore over a source directory', async () => {
    await expect(
      restoreSqliteCopyRun({
        runDir: run.runDir,
        targetDir: path.dirname(stores.campaignPath),
      }),
    ).rejects.toMatchObject({ code: SqliteCopyErrorCode.RefusedPath });
  });

  it.each([
    [
      'snapshot',
      (r: ISqliteCopyRunResult) => r.manifest.databases[0].snapshot.file,
    ],
    [
      'retained original',
      (r: ISqliteCopyRunResult) => r.manifest.databases[1].originals[0].file,
    ],
    [
      'key list',
      (r: ISqliteCopyRunResult) => r.manifest.databases[0].keysFile.file,
    ],
  ])('detects a tampered %s and refuses to restore', async (_name, pick) => {
    const file = path.join(run.runDir, pick(run));
    if (file.endsWith('.json')) appendFileSync(file, ' ');
    else flipByte(file, 100);
    const verification = await verifySqliteCopyRun({ runDir: run.runDir });
    expect(verification.ok).toBe(false);
    expect(verification.problems.join('\n')).toContain(pick(run));
    const targetDir = path.join(dir, 'restored');
    await expect(
      restoreSqliteCopyRun({ runDir: run.runDir, targetDir }),
    ).rejects.toMatchObject({ code: SqliteCopyErrorCode.RunInvalid });
    expect(existsSync(targetDir)).toBe(false);
  });

  it('detects a rewritten manifest and a mismatched expected hash', async () => {
    const manifestPath = path.join(run.runDir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.databases[0].inventory.tables[0].rowCount += 1;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    expect(
      (await verifySqliteCopyRun({ runDir: run.runDir })).problems,
    ).toEqual(
      expect.arrayContaining(['manifest hash does not match its contents']),
    );

    const other = mkdtempSync(path.join(tmpdir(), 'mek-dbrestore-hash-'));
    try {
      await expect(
        restoreSqliteCopyRun({
          runDir: run.runDir,
          targetDir: path.join(other, 'restored'),
          expectedRunHash: '0'.repeat(64),
        }),
      ).rejects.toMatchObject({ code: SqliteCopyErrorCode.RunInvalid });
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it('stages an independent copy, survives interrupted staging and restores after transformation', async () => {
    const stagingDir = path.join(dir, 'staging');
    await expect(
      createSqliteStagingCopy({
        runDir: run.runDir,
        stagingDir,
        hooks: {
          afterStage: (stage) => {
            if (stage === SqliteCopyStage.StagingCopied) {
              throw new Error('crash while staging');
            }
          },
        },
      }),
    ).rejects.toThrow('crash while staging');
    expect(existsSync(stagingDir)).toBe(false);

    const staged = await createSqliteStagingCopy({
      runDir: run.runDir,
      stagingDir,
      expectedRunHash: run.runHash,
    });
    expect(staged.fromRunHash).toBe(run.runHash);
    expect(Object.keys(staged.databases)).toEqual(['campaign', 'match']);

    // The domain coordinator transforms staging in place.
    const staging = new Database(staged.databases.campaign);
    staging.exec(
      "DELETE FROM legacy_unknown_notes; UPDATE custom_units SET era = 'changed'",
    );
    staging.close();

    await expect(
      createSqliteStagingCopy({ runDir: run.runDir, stagingDir }),
    ).rejects.toMatchObject({ code: SqliteCopyErrorCode.TargetNotEmpty });

    expect((await verifySqliteCopyRun({ runDir: run.runDir })).ok).toBe(true);
    const restored = await restoreSqliteCopyRun({
      runDir: run.runDir,
      targetDir: path.join(dir, 'restored'),
    });
    expect(restored.databases.every((d) => d.differences.length === 0)).toBe(
      true,
    );
  });

  it('retries an interrupted restoration cleanly', async () => {
    const targetDir = path.join(dir, 'restored');
    await expect(
      restoreSqliteCopyRun({
        runDir: run.runDir,
        targetDir,
        hooks: {
          afterStage: (stage) => {
            if (stage === SqliteCopyStage.RestoreVerified) {
              throw new Error('crash while restoring');
            }
          },
        },
      }),
    ).rejects.toThrow('crash while restoring');
    expect(existsSync(targetDir)).toBe(false);

    mkdirSync(targetDir);
    const restored = await restoreSqliteCopyRun({
      runDir: run.runDir,
      targetDir,
    });
    expect(restored.databases).toHaveLength(2);
  });
});
