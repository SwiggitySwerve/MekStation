/**
 * Staging and restoration from a verified copy run. Both build a hidden
 * sibling directory, prove each copied snapshot, then rename it onto an
 * absent or empty target, so an interruption never leaves a complete-
 * looking target. Neither ever writes to the run or to a source location.
 *
 * Staging is the domain coordinator's working copy and may be transformed.
 * Restoration is a proof that the run alone recreates every database.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  SqliteCopyStage,
  type ICreateSqliteStagingCopyOptions,
  type IRestoreSqliteCopyRunOptions,
  type ISqliteCopyDatabaseEntry,
  type ISqliteCopyHooks,
  type ISqliteCopyManifest,
  type ISqliteRestoredDatabase,
  type ISqliteRestoreResult,
  type ISqliteStagingResult,
  type ISqliteVerificationScope,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
import {
  SqliteCopyError,
  SqliteCopyErrorCode,
} from '@/services/persistence/cutover/sqlite/sqliteCopyErrors';

import {
  assertEmptyOrMissing,
  copyDurable,
  partialSibling,
  publishDirectory,
} from './sqliteCopyFiles';
import {
  assertApartFromSources,
  assertExplicitPath,
  checkCopyPath,
  isSameOrInside,
  resolveInsideRun,
} from './sqliteCopyPaths';
import {
  reinventorySnapshot,
  verifySqliteCopyRun,
} from './verifySqliteCopyRun';

interface IVerifiedRun {
  readonly manifest: ISqliteCopyManifest;
  readonly entries: readonly ISqliteCopyDatabaseEntry[];
  readonly targetDir: string;
}

async function openVerifiedRun(
  runDir: string,
  target: string,
  role: string,
  expectedRunHash: string | undefined,
  labels: readonly string[] | undefined,
  verificationScope: ISqliteVerificationScope | undefined,
): Promise<IVerifiedRun> {
  const targetDir = assertExplicitPath(target, role);
  checkCopyPath(targetDir, 'directory', true);
  const verification = await verifySqliteCopyRun({
    runDir,
    expectedRunHash,
    verificationScope,
  });
  if (!verification.ok || !verification.manifest) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.RunInvalid,
      `copy run failed verification: ${runDir}`,
      verification.problems,
    );
  }
  const manifest = verification.manifest;
  if (isSameOrInside(targetDir, runDir) || isSameOrInside(runDir, targetDir)) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.RefusedPath,
      `${role} must be outside the copy run: ${targetDir}`,
    );
  }
  assertApartFromSources(
    targetDir,
    manifest.databases.map((entry) => entry.sourcePath),
    role,
  );
  const wanted = labels ?? manifest.databases.map((entry) => entry.label);
  const entries = wanted.map((label) => {
    const entry = manifest.databases.find((db) => db.label === label);
    if (!entry) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.InvalidOptions,
        `the run has no database labelled ${label}`,
      );
    }
    return entry;
  });
  await assertEmptyOrMissing(targetDir, role);
  return { manifest, entries, targetDir };
}

/** Copies each snapshot into `partial` and re-proves it there. */
async function copyAndProve(
  runDir: string,
  partial: string,
  entries: readonly ISqliteCopyDatabaseEntry[],
): Promise<ISqliteRestoredDatabase[]> {
  const out: ISqliteRestoredDatabase[] = [];
  for (const entry of entries) {
    const copy = path.join(partial, `${entry.label}.db`);
    const digest = await copyDurable(
      resolveInsideRun(runDir, entry.snapshot.file),
      copy,
    );
    const differences =
      digest.sha256 === entry.snapshot.sha256
        ? reinventorySnapshot(copy, entry).differences
        : ['copied bytes differ from the recorded snapshot'];
    out.push({
      label: entry.label,
      path: copy,
      sha256: digest.sha256,
      differences,
    });
  }
  const failed = out.filter((db) => db.differences.length > 0);
  if (failed.length > 0) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.RestoreMismatch,
      `copied databases do not match the run (partial left at ${partial})`,
      failed.flatMap((db) => db.differences.map((d) => `${db.label}: ${d}`)),
    );
  }
  return out;
}

async function publish(
  partial: string,
  targetDir: string,
  role: string,
  stage: SqliteCopyStage,
  hooks: ISqliteCopyHooks | undefined,
): Promise<void> {
  // A crash before the rename leaves only the hidden partial sibling.
  await hooks?.afterStage?.(stage);
  await publishDirectory(partial, targetDir, role);
}

export async function createSqliteStagingCopy(
  options: ICreateSqliteStagingCopyOptions,
): Promise<ISqliteStagingResult> {
  const role = 'staging directory';
  const { manifest, entries, targetDir } = await openVerifiedRun(
    options.runDir,
    options.stagingDir,
    role,
    options.expectedRunHash,
    options.labels,
    options.verificationScope,
  );
  const partial = partialSibling(targetDir, 'staging');
  await mkdir(partial, { recursive: true });
  const copied = await copyAndProve(options.runDir, partial, entries);
  await writeFile(
    path.join(partial, 'staging.json'),
    `${JSON.stringify(
      {
        fromRunId: manifest.runId,
        fromRunHash: manifest.manifestHash,
        databases: copied.map(({ label, sha256 }) => ({ label, sha256 })),
      },
      null,
      2,
    )}\n`,
    { flag: 'wx' },
  );
  await publish(
    partial,
    targetDir,
    role,
    SqliteCopyStage.StagingCopied,
    options.hooks,
  );
  return {
    stagingDir: targetDir,
    fromRunHash: manifest.manifestHash,
    inventoryHashes: Object.freeze(
      Object.fromEntries(
        entries.map((entry) => [entry.label, entry.inventory.contentHash]),
      ),
    ),
    databases: Object.fromEntries(
      copied.map((db) => [db.label, path.join(targetDir, `${db.label}.db`)]),
    ),
  };
}

export async function restoreSqliteCopyRun(
  options: IRestoreSqliteCopyRunOptions,
): Promise<ISqliteRestoreResult> {
  const role = 'restore target';
  const { manifest, entries, targetDir } = await openVerifiedRun(
    options.runDir,
    options.targetDir,
    role,
    options.expectedRunHash,
    options.labels,
    options.verificationScope,
  );
  const partial = partialSibling(targetDir, 'restore');
  await mkdir(partial, { recursive: true });
  const restored = await copyAndProve(options.runDir, partial, entries);
  await writeFile(
    path.join(partial, 'restore.json'),
    `${JSON.stringify(
      {
        fromRunId: manifest.runId,
        fromRunHash: manifest.manifestHash,
        databases: restored.map(({ label, sha256 }) => ({ label, sha256 })),
      },
      null,
      2,
    )}\n`,
    { flag: 'wx' },
  );
  await publish(
    partial,
    targetDir,
    role,
    SqliteCopyStage.RestoreVerified,
    options.hooks,
  );
  return {
    targetDir,
    fromRunHash: manifest.manifestHash,
    databases: restored.map((db) => ({
      ...db,
      path: path.join(targetDir, `${db.label}.db`),
    })),
  };
}
