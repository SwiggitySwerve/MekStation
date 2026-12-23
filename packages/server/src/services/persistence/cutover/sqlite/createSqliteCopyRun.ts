/**
 * Offline copy run. Copies each supplied SQLite file set (main, `-wal`,
 * `-shm`, `-journal`) byte for byte into the run, then builds a
 * single-file snapshot from those retained copies, never from the source:
 * SQLite replays committed WAL frames and rolls back a hot journal there,
 * and the snapshot is checkpointed into rollback-journal mode. The sources
 * are read only by plain file reads and are never opened with SQLite.
 *
 * The caller must stop every writer first. The run fingerprints each
 * source before and after copying and refuses if any content file changed.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import {
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import {
  SqliteCopyStage,
  SqliteOriginalRole,
  type ICreateSqliteCopyRunOptions,
  type ISqliteCopyDatabaseEntry,
  type ISqliteCopyRunResult,
  type ISqliteOriginalRecord,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
import {
  SqliteCopyError,
  SqliteCopyErrorCode,
} from '@/services/persistence/cutover/sqlite/sqliteCopyErrors';

import { canonicalJson } from './sqliteCanonical';
import {
  contentFingerprint,
  copyDurable,
  digestFile,
  exists,
  fsyncDir,
  fsyncFile,
  finishStandaloneDatabase,
  sourceFiles,
} from './sqliteCopyFiles';
import {
  RUN_PARTIAL_PREFIX,
  runIdFor,
  sealManifest,
  SQLITE_COPY_FORMAT,
  writeManifest,
} from './sqliteCopyManifest';
import {
  assertApartFromSources,
  assertExplicitPath,
  assertLabel,
  checkCopyPath,
} from './sqliteCopyPaths';
import { inventorySqliteDatabase } from './sqliteInventory';
import { verifySqliteCopyRun } from './verifySqliteCopyRun';

interface IValidatedSource {
  readonly label: string;
  readonly path: string;
}

async function validate(
  options: ICreateSqliteCopyRunOptions,
): Promise<{ sources: IValidatedSource[]; destinationDir: string }> {
  if (options.quiescence?.writersStopped !== true) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.InvalidOptions,
      'quiescence.writersStopped must be true: stop every writer before copying',
    );
  }
  if (!Array.isArray(options.sources) || options.sources.length === 0) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.InvalidOptions,
      'at least one source is required',
    );
  }
  const sources = options.sources.map((source) => ({
    label: assertLabel(source.label),
    path: assertExplicitPath(source.path, `source ${source.label}`),
  }));
  const labels = new Set(sources.map((s) => s.label));
  const paths = new Set(
    sources.map((s) =>
      process.platform === 'win32' ? s.path.toLowerCase() : s.path,
    ),
  );
  if (labels.size !== sources.length || paths.size !== sources.length) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.InvalidOptions,
      'source labels and paths must be unique',
    );
  }
  const destinationDir = assertExplicitPath(
    options.destinationDir,
    'destination',
  );
  assertApartFromSources(
    destinationDir,
    sources.map((s) => s.path),
    'destination',
  );
  checkCopyPath(destinationDir, 'directory', true);
  for (const source of sources) {
    const info = await stat(source.path).catch(() => null);
    if (!info?.isFile()) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.SourceMissing,
        `source ${source.label} is not a file: ${source.path}`,
      );
    }
  }
  return { sources, destinationDir };
}

async function retainOriginals(
  partial: string,
  source: IValidatedSource,
): Promise<ISqliteOriginalRecord[]> {
  const records: ISqliteOriginalRecord[] = [];
  for (const file of await sourceFiles(source.path)) {
    const relative = `originals/${source.label}/${path.basename(file.path)}`;
    const digest = await copyDurable(
      file.path,
      path.join(partial, ...relative.split('/')),
    );
    records.push({
      role: file.role,
      sourcePath: file.path,
      file: relative,
      ...digest,
    });
  }
  return records;
}

/** Rebuilds a consistent single-file database from the retained copies. */
async function writeSnapshot(
  partial: string,
  label: string,
  originals: readonly ISqliteOriginalRecord[],
): Promise<string> {
  const workDir = path.join(partial, 'work', label);
  const workMain = path.join(workDir, `${label}.db`);
  await mkdir(workDir, { recursive: true });
  for (const original of originals) {
    if (original.role === SqliteOriginalRole.Shm) continue;
    const suffix =
      original.role === SqliteOriginalRole.Main ? '' : `-${original.role}`;
    await copyFile(
      path.join(partial, ...original.file.split('/')),
      workMain + suffix,
      constants.COPYFILE_EXCL,
    );
  }
  const db = new Database(workMain, { fileMustExist: true });
  try {
    finishStandaloneDatabase(db, label);
  } finally {
    db.close();
  }
  const relative = `snapshot/${label}.db`;
  const snapshot = path.join(partial, 'snapshot', `${label}.db`);
  await mkdir(path.dirname(snapshot), { recursive: true });
  await rename(workMain, snapshot);
  await fsyncFile(snapshot);
  await rm(workDir, { recursive: true, force: true });
  return relative;
}

async function listIncomplete(destinationDir: string): Promise<string[]> {
  if (!(await exists(destinationDir))) return [];
  return (await readdir(destinationDir))
    .filter((name) => name.startsWith(RUN_PARTIAL_PREFIX))
    .map((name) => path.join(destinationDir, name))
    .sort();
}

export async function createSqliteCopyRun(
  options: ICreateSqliteCopyRunOptions,
): Promise<ISqliteCopyRunResult> {
  const { sources, destinationDir } = await validate(options);
  const afterStage = options.hooks?.afterStage ?? (() => undefined);
  const incompleteRuns = await listIncomplete(destinationDir);
  await mkdir(destinationDir, { recursive: true });
  const partial = path.join(
    destinationDir,
    `${RUN_PARTIAL_PREFIX}${randomBytes(6).toString('hex')}`,
  );
  await mkdir(partial);

  const before = new Map<string, string>();
  for (const source of sources) {
    before.set(source.label, await contentFingerprint(source.path));
  }
  await afterStage(SqliteCopyStage.Fingerprinted);

  const retained = new Map<string, ISqliteOriginalRecord[]>();
  for (const source of sources) {
    retained.set(source.label, await retainOriginals(partial, source));
  }
  const changed: string[] = [];
  for (const source of sources) {
    if ((await contentFingerprint(source.path)) !== before.get(source.label)) {
      changed.push(`${source.label}: ${source.path}`);
    }
    const copied = (retained.get(source.label) ?? [])
      .filter((o) => o.role !== SqliteOriginalRole.Shm)
      .map((o) => `${o.role}:${o.bytes}:${o.sha256}`)
      .join('|');
    if (copied !== before.get(source.label)) {
      changed.push(`${source.label}: retained copy differs from fingerprint`);
    }
  }
  if (changed.length > 0) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.SourceChangedDuringCopy,
      `sources changed during the copy; stop every writer and retry (partial left at ${partial})`,
      changed,
    );
  }
  await afterStage(SqliteCopyStage.OriginalsRetained);

  const snapshots = new Map<string, string>();
  for (const source of sources) {
    snapshots.set(
      source.label,
      await writeSnapshot(
        partial,
        source.label,
        retained.get(source.label) ?? [],
      ),
    );
  }
  await rm(path.join(partial, 'work'), { recursive: true, force: true });
  await afterStage(SqliteCopyStage.SnapshotWritten);

  const databases: ISqliteCopyDatabaseEntry[] = [];
  for (const source of sources) {
    const snapshotFile = snapshots.get(source.label) ?? '';
    const snapshotPath = path.join(partial, ...snapshotFile.split('/'));
    const db = new Database(snapshotPath, {
      readonly: true,
      fileMustExist: true,
    });
    let result: ReturnType<typeof inventorySqliteDatabase>;
    try {
      result = inventorySqliteDatabase(db);
    } finally {
      db.close();
    }
    if (canonicalJson(result.inventory.integrity) !== canonicalJson(['ok'])) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.IntegrityFailed,
        `${source.label}: integrity_check failed (partial left at ${partial})`,
        result.inventory.integrity,
      );
    }
    const keysFile = `inventory/${source.label}.keys.json`;
    const keysPath = path.join(
      partial,
      'inventory',
      `${source.label}.keys.json`,
    );
    await mkdir(path.dirname(keysPath), { recursive: true });
    await writeFile(keysPath, canonicalJson(result.keys), { flag: 'wx' });
    databases.push({
      label: source.label,
      sourcePath: source.path,
      originals: retained.get(source.label) ?? [],
      snapshot: { file: snapshotFile, ...(await digestFile(snapshotPath)) },
      keysFile: { file: keysFile, ...(await digestFile(keysPath)) },
      inventory: result.inventory,
    });
  }
  await afterStage(SqliteCopyStage.Inventoried);

  const runId = runIdFor(databases);
  const manifest = sealManifest({
    format: SQLITE_COPY_FORMAT,
    runId,
    createdAt: new Date().toISOString(),
    quiescence: {
      writersStopped: true,
      ...(options.quiescence.note === undefined
        ? {}
        : { note: options.quiescence.note }),
      sourcesStableDuringCopy: true,
    },
    databases,
  });
  await writeManifest(partial, manifest);
  await afterStage(SqliteCopyStage.ManifestWritten);

  const runDir = path.join(destinationDir, runId);
  if (await exists(runDir)) {
    const existing = await verifySqliteCopyRun({ runDir });
    // A content id describes the logical databases. It does not prove
    // that this run actually retained the exact files supplied today.
    if (
      !existing.ok ||
      !existing.manifest ||
      canonicalJson(existing.manifest.databases) !== canonicalJson(databases)
    ) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.ExistingRunInvalid,
        `an existing run with the same content fails verification or covers different originals; nothing was replaced (new copy left at ${partial})`,
        existing.problems,
      );
    }
    await rm(partial, { recursive: true, force: true });
    return {
      runDir,
      runHash: existing.manifest.manifestHash,
      reused: true,
      manifest: existing.manifest,
      incompleteRuns,
    };
  }
  await rename(partial, runDir);
  await fsyncDir(destinationDir);
  return {
    runDir,
    runHash: manifest.manifestHash,
    reused: false,
    manifest,
    incompleteRuns,
  };
}
