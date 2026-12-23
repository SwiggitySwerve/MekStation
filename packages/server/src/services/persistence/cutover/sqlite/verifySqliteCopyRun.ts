/**
 * Re-proves a finished copy run from disk: the manifest seal, every file
 * hash, and a fresh inventory of each snapshot against the recorded one.
 * Reports problems instead of throwing, so a caller sees all of them.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';

import type {
  ISqliteCopyDatabaseEntry,
  ISqliteFileRecord,
  ISqliteRunVerification,
  ISqliteVerificationScope,
  IVerifySqliteCopyRunOptions,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';

import { canonicalJson, sha256Hex } from './sqliteCanonical';
import {
  checkStandaloneDatabase,
  digestFile,
  type IFileDigest,
} from './sqliteCopyFiles';
import { readManifest } from './sqliteCopyManifest';
import { checkCopyPath, resolveInsideRun } from './sqliteCopyPaths';
import {
  compareSqliteInventories,
  inventorySqliteDatabase,
} from './sqliteInventory';

class SqliteVerificationScope implements ISqliteVerificationScope {
  readonly kind = 'sqlite-verification-scope' as const;
  readonly #proven = new Set<string>();

  has(digestKey: string): boolean {
    return this.#proven.has(digestKey);
  }

  record(digestKey: string): void {
    this.#proven.add(digestKey);
  }
}

/**
 * Creates a caller-owned per-attempt proof scope for immutable backup
 * snapshots. Reusing a scope requires `expectedRunHash`, and every call still
 * verifies the manifest, expected hash, all original/keys/snapshot file hashes,
 * link/path rules, and standalone sidecar checks on disk.
 */
export function createSqliteVerificationScope(): ISqliteVerificationScope {
  return new SqliteVerificationScope();
}

interface ICheckedFile {
  readonly path: string;
  readonly digest: IFileDigest;
}

async function checkFile(
  runDir: string,
  record: ISqliteFileRecord,
  problems: string[],
): Promise<ICheckedFile | null> {
  try {
    const resolved = resolveInsideRun(runDir, record.file);
    checkCopyPath(resolved, 'file');
    const digest = await digestFile(resolved);
    if (digest.sha256 !== record.sha256 || digest.bytes !== record.bytes) {
      problems.push(`${record.file}: sha256 or size differs from the manifest`);
      return null;
    }
    return { path: resolved, digest };
  } catch (error) {
    problems.push((error as Error).message);
    return null;
  }
}

function inventoryStandaloneSnapshot(
  snapshotPath: string,
  entry: ISqliteCopyDatabaseEntry,
): { differences: string[]; keysSha256: string } {
  const db = new Database(snapshotPath, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    const { inventory, keys } = inventorySqliteDatabase(db);
    return {
      differences: compareSqliteInventories(entry.inventory, inventory),
      keysSha256: sha256Hex(canonicalJson(keys)),
    };
  } finally {
    db.close();
  }
}

function snapshotProofKey(
  manifestHash: string,
  entry: ISqliteCopyDatabaseEntry,
  snapshotDigest: IFileDigest,
  keysDigest: IFileDigest,
  originalDigests: readonly IFileDigest[],
): string {
  return sha256Hex(
    canonicalJson({
      manifestHash,
      label: entry.label,
      snapshotBytes: snapshotDigest.bytes,
      snapshotSha256: snapshotDigest.sha256,
      keysBytes: keysDigest.bytes,
      keysSha256: keysDigest.sha256,
      originals: originalDigests.map((digest) => [digest.bytes, digest.sha256]),
      inventorySha256: sha256Hex(canonicalJson(entry.inventory)),
    }),
  );
}

/** Opens a snapshot read-only and compares a fresh inventory and key list. */
export function reinventorySnapshot(
  snapshotPath: string,
  entry: ISqliteCopyDatabaseEntry,
): { differences: string[]; keysSha256: string } {
  checkStandaloneDatabase(snapshotPath);
  return inventoryStandaloneSnapshot(snapshotPath, entry);
}

export async function verifySqliteCopyRun(
  options: IVerifySqliteCopyRunOptions,
): Promise<ISqliteRunVerification> {
  let scope: SqliteVerificationScope | null = null;
  if (options.verificationScope !== undefined) {
    if (!(options.verificationScope instanceof SqliteVerificationScope)) {
      return { ok: false, problems: ['invalid sqlite verification scope'] };
    }
    scope = options.verificationScope;
  }
  const { manifest, problems } = await readManifest(options.runDir);
  if (!manifest) return { ok: false, problems };
  if (
    options.expectedRunHash !== undefined &&
    options.expectedRunHash !== manifest.manifestHash
  ) {
    problems.push('manifest hash differs from the expected run hash');
  }
  if (problems.length > 0) return { ok: false, problems };
  const scopeEnabled =
    scope !== null &&
    options.expectedRunHash !== undefined &&
    options.expectedRunHash === manifest.manifestHash;
  const newlyProven: string[] = [];
  for (const entry of manifest.databases) {
    const originalDigests: IFileDigest[] = [];
    let originalsOk = true;
    for (const original of entry.originals) {
      const checkedOriginal = await checkFile(
        options.runDir,
        original,
        problems,
      );
      if (!checkedOriginal) originalsOk = false;
      else originalDigests.push(checkedOriginal.digest);
    }
    const keysChecked = await checkFile(
      options.runDir,
      entry.keysFile,
      problems,
    );
    const snapshotChecked = await checkFile(
      options.runDir,
      entry.snapshot,
      problems,
    );
    if (!snapshotChecked) continue;
    try {
      checkStandaloneDatabase(snapshotChecked.path);
      const proofKey =
        scopeEnabled && originalsOk && keysChecked !== null
          ? snapshotProofKey(
              manifest.manifestHash,
              entry,
              snapshotChecked.digest,
              keysChecked.digest,
              originalDigests,
            )
          : null;
      if (proofKey !== null && scope !== null && scope.has(proofKey)) {
        continue;
      }
      const fresh = inventoryStandaloneSnapshot(snapshotChecked.path, entry);
      for (const difference of fresh.differences) {
        problems.push(`${entry.label}: ${difference}`);
      }
      if (fresh.keysSha256 !== entry.keysFile.sha256) {
        problems.push(
          `${entry.label}: recomputed keys differ from ${entry.keysFile.file}`,
        );
      } else if (fresh.differences.length === 0 && proofKey !== null) {
        newlyProven.push(proofKey);
      }
    } catch (error) {
      problems.push(
        `${entry.snapshot.file}: cannot be inventoried: ${(error as Error).message}`,
      );
    }
  }
  if (problems.length === 0 && scopeEnabled && scope !== null) {
    for (const key of newlyProven) {
      scope.record(key);
    }
  }
  return {
    ok: problems.length === 0,
    problems,
    runHash: manifest.manifestHash,
    manifest,
  };
}
