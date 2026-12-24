/**
 * A verified backup may be reused. Every attempt gets fresh staging and
 * rollback copies, and no attempt is treated as a completed rehearsal until
 * it has a verified report.
 */
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';

import { entryAt } from '@/utils/indexed';

import { prepareCampaignCutover } from '../campaign/prepareCampaignCutover';
import {
  backupFiles,
  restoreFiles,
  verifyBackup,
  BACKUP_FILES_DIR,
} from '../files';
import {
  createSqliteCopyRun,
  createSqliteVerificationScope,
  restoreSqliteCopyRun,
  verifySqliteCopyRun,
  type ISqliteCopyRunResult,
} from '../sqlite';
import {
  copyDurable,
  digestFile,
  exists,
  checkStandaloneDatabase,
} from '../sqlite/sqliteCopyFiles';
import { checkCopyPath } from '../sqlite/sqliteCopyPaths';
import {
  inspectSources,
  proof,
  readBrowserCopy,
  readRehearsalInput,
  checkFileListing,
  checkedFileInventory,
  type IRehearsalInput,
} from './rehearsalSources';

export interface ICopyPaths {
  readonly campaign: string;
  readonly matches: string | null;
  readonly browser: string | null;
  readonly files: string | null;
}

type InputProof = Awaited<ReturnType<typeof inspectSources>>;

async function directory(target: string) {
  checkCopyPath(target, 'directory', true);
  await mkdir(target, { recursive: true, mode: 0o700 });
  checkCopyPath(target, 'directory');
  return target;
}

async function copyProfile(
  from: string | null,
  to: string,
  expected: InputProof['browser'],
) {
  if (!from || !expected) return null;
  const destination = path.join(to, 'browser.json');
  checkCopyPath(destination, 'file', true);
  if (!(await exists(destination))) await copyDurable(from, destination);
  if ((await readBrowserCopy(destination)).sha256 !== expected.sha256)
    throw new Error('Browser backup or restored bytes differ.');
  return destination;
}

async function verifyProfile(
  file: string | null,
  expected: InputProof['browser'],
) {
  if (!file || !expected) {
    if (file || expected) throw new Error('Browser presence changed.');
    return;
  }
  if ((await readBrowserCopy(file)).sha256 !== expected.sha256)
    throw new Error('Browser copy changed.');
}

async function copyFiles(
  backupRoot: string | null,
  target: string,
  expected: InputProof['files'],
) {
  if (!backupRoot || !expected) return null;
  const targetRoot = await directory(path.join(target, 'files'));
  const restored = await restoreFiles({ backupRoot, targetRoot });
  if (!restored.ok || proof(restored.inventory) !== proof(expected))
    throw new Error('File restore did not match the source inventory.');
  return targetRoot;
}

async function checkFiles(
  input: IRehearsalInput,
  original: InputProof,
  root: string | null,
) {
  if (!input.files || !root) {
    if (input.files || root)
      throw new Error('File inventory presence changed.');
    return;
  }
  if (
    proof(await checkedFileInventory(root, input.files.records)) !==
    proof(original.files)
  )
    throw new Error('File copy changed.');
}

async function backupSet(input: IRehearsalInput, original: InputProof) {
  const root = await directory(
    path.join(input.output, 'backups', original.sourceHash),
  );
  const destinationDir = await directory(path.join(root, 'sqlite'));
  const sql = await createSqliteCopyRun({
    destinationDir,
    sources: original.sources,
    quiescence: { writersStopped: true },
  });
  const browser = await copyProfile(input.browser, root, original.browser);
  const files = input.files
    ? await directory(path.join(root, 'carried'))
    : null;
  if (input.files && files) {
    await directory(path.join(files, BACKUP_FILES_DIR));
    const result = await backupFiles({
      sourceRoot: input.files.root,
      backupRoot: files,
      files: input.files.records,
    });
    if (!result.ok || proof(result.receipt.inventory) !== proof(original.files))
      throw new Error('File backup failed verification.');
  }
  const backup = Object.freeze({
    runDir: sql.runDir,
    expectedRunHash: sql.runHash,
    browser,
    files,
  });
  return { backup, sql };
}

async function ensureSqlCopies(
  sql: ISqliteCopyRunResult,
  target: ICopyPaths,
  staging: boolean,
) {
  for (const db of sql.manifest.databases) {
    const file = db.label === 'campaign' ? target.campaign : target.matches;
    if (!file) throw new Error('A database copy is missing.');
    checkStandaloneDatabase(file);
    if (staging && db.label === 'campaign') continue;
    if ((await digestFile(file)).sha256 !== db.snapshot.sha256)
      throw new Error('A restored database changed.');
  }
}

export async function prepareCopies(
  value: IRehearsalInput,
): Promise<PreparedCopies> {
  const input = readRehearsalInput(value);
  const original = await inspectSources(input);
  const { backup, sql } = await backupSet(input, original);
  const attempt = await mkdtemp(
    path.join(await directory(path.join(input.output, 'attempts')), 'run-'),
  );
  const staged = await directory(path.join(attempt, 'stage'));
  const rollback = await directory(path.join(attempt, 'restore'));
  // Only immutable backup inventories are shared within this attempt. File
  // digests, path guards and both working copies are checked independently.
  const verifiedBackup = {
    ...backup,
    verificationScope: createSqliteVerificationScope(),
  };
  const restore = await restoreSqliteCopyRun({
    ...verifiedBackup,
    targetDir: path.join(rollback, 'sqlite'),
  });
  const prepared = await prepareCampaignCutover({
    ...verifiedBackup,
    stagingDir: path.join(staged, 'sqlite'),
  });

  async function workingSet(
    root: string,
    paths: Readonly<Record<string, string>>,
  ): Promise<ICopyPaths> {
    return Object.freeze({
      campaign: entryAt(paths, 'campaign'),
      matches: paths.matches ?? null,
      browser: await copyProfile(backup.browser, root, original.browser),
      files: await copyFiles(backup.files, root, original.files),
    });
  }
  const restored = await workingSet(
    rollback,
    Object.fromEntries(restore.databases.map((d) => [d.label, d.path])),
  );
  const stage = await workingSet(staged, prepared.databases);
  const check = async () => {
    if ((await inspectSources(input)).sourceHash !== original.sourceHash)
      throw new Error('Supplied copies changed after the write stop.');
    const verified = await verifySqliteCopyRun(verifiedBackup);
    if (!verified.ok || verified.runHash !== backup.expectedRunHash)
      throw new Error('The SQLite backup no longer verifies.');
    await verifyProfile(backup.browser, original.browser);
    if (backup.files && input.files) {
      const checked = await verifyBackup(backup.files);
      if (
        !checked.ok ||
        proof(checked.receipt.inventory) !== proof(original.files)
      )
        throw new Error('File backup changed.');
      // verifyBackup just reconciled the full contents of every listed file.
      await checkFileListing(
        path.join(backup.files, BACKUP_FILES_DIR),
        input.files.records,
      );
    }
    for (const target of [restored, stage]) {
      await ensureSqlCopies(sql, target, target === stage);
      await verifyProfile(target.browser, original.browser);
      await checkFiles(input, original, target.files);
    }
  };
  await check();
  return Object.freeze({
    attempt,
    sourceHash: original.sourceHash,
    backup,
    stage,
    restored,
    fileInventory: original.files,
    convert: prepared.convert,
    check,
  });
}
export type PreparedCopies = Readonly<{
  attempt: string;
  sourceHash: string;
  backup: Awaited<ReturnType<typeof backupSet>>['backup'];
  stage: ICopyPaths;
  restored: ICopyPaths;
  fileInventory: InputProof['files'];
  convert: Awaited<ReturnType<typeof prepareCampaignCutover>>['convert'];
  check: () => Promise<void>;
}>;
