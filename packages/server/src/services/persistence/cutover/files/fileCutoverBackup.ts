/**
 * Copy-only verified backup and repeatable restore for carried files.
 * Layout under the backup root: `files/<relative path>` holds each file's
 * exact bytes and `file-cutover-receipt.json`, written last, holds the
 * inventory. A receipt therefore marks a verified backup. Neither
 * operation deletes or overwrites anything. See RULES.md §Backup and
 * §Restore.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import path from 'node:path';

import type {
  FileCutoverResult,
  IFileBackupReceipt,
  IFileCopyOutcome,
  IFileCutoverFailure,
  IFileInventory,
  IFileRecordRequest,
} from '@/services/persistence/cutover/files/fileCutoverTypes';

import {
  FileCutoverFailureCode,
  FileRecordKind,
} from '@/services/persistence/cutover/files/fileCutoverTypes';

import type { IInventoriedFile } from './fileCutoverInventory';

import {
  inventoryFiles,
  inventoryFilesWithBytes,
  reconcileInventories,
  reconciliationFailures,
  requestsFor,
} from './fileCutoverInventory';
import { checkRoot, probeFile, writeNewFile } from './fileCutoverIo';
import { rootsOverlap } from './fileCutoverPaths';

export const BACKUP_RECEIPT_NAME = 'file-cutover-receipt.json';
export const BACKUP_FILES_DIR = 'files';

export interface IBackupFilesInput {
  readonly sourceRoot: string;
  readonly backupRoot: string;
  readonly files: readonly IFileRecordRequest[];
}

export interface IRestoreFilesInput {
  readonly backupRoot: string;
  readonly targetRoot: string;
}

export type BackupResult = FileCutoverResult<
  IFileCopyOutcome & { readonly receipt: IFileBackupReceipt }
>;
export type RestoreResult = FileCutoverResult<
  IFileCopyOutcome & { readonly inventory: IFileInventory }
>;

export function serializeReceipt(receipt: IFileBackupReceipt): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(receipt, null, 2)}\n`);
}

const filesRoot = (backupRoot: string) =>
  path.join(path.resolve(backupRoot), BACKUP_FILES_DIR);

async function checkRoots(
  first: string,
  firstLabel: string,
  second: string,
  secondLabel: string,
): Promise<IFileCutoverFailure[]> {
  if (rootsOverlap(first, second)) {
    return [
      {
        code: FileCutoverFailureCode.RootOverlap,
        path: `${firstLabel},${secondLabel}`,
        detail: 'one root contains the other',
      },
    ];
  }
  const failures = await Promise.all([
    checkRoot(first, firstLabel),
    checkRoot(second, secondLabel),
  ]);
  return failures.filter((failure) => failure !== null);
}

/**
 * Plans an exclusive copy into `root`: absent paths are copied, identical
 * paths are skipped, anything else fails before a single byte is written.
 */
async function planCopy(
  root: string,
  files: readonly IInventoriedFile[],
): Promise<
  | { ok: true; toWrite: IInventoriedFile[]; alreadyPresent: string[] }
  | { ok: false; failures: IFileCutoverFailure[] }
> {
  const failures: IFileCutoverFailure[] = [];
  const toWrite: IInventoriedFile[] = [];
  const alreadyPresent: string[] = [];
  for (const file of files) {
    const probe = await probeFile(root, file.record.path);
    if (probe.state === 'failed') failures.push(probe.failure);
    else if (probe.state === 'absent') toWrite.push(file);
    else if (probe.sha256 === file.record.sha256) {
      alreadyPresent.push(file.record.path);
    } else {
      failures.push({
        code: FileCutoverFailureCode.DestinationConflict,
        path: file.record.path,
        detail: 'destination holds different bytes',
      });
    }
  }
  return failures.length > 0
    ? { ok: false, failures }
    : { ok: true, toWrite, alreadyPresent };
}

/** Writes each file at `<prefix>/<path>` under `root` (`prefix` may be empty). */
async function writeAll(
  root: string,
  prefix: string,
  files: readonly IInventoriedFile[],
): Promise<IFileCutoverFailure[]> {
  const failures: IFileCutoverFailure[] = [];
  for (const file of files) {
    const relative = prefix
      ? `${prefix}/${file.record.path}`
      : file.record.path;
    const failure = await writeNewFile(root, relative, file.bytes);
    if (failure) failures.push(failure);
  }
  return failures;
}

/**
 * Copies the listed files from `sourceRoot` into `backupRoot`, proves the
 * source did not change during the copy and that the backup holds the
 * same bytes, then writes the receipt. A repeat run with unchanged inputs
 * copies nothing and succeeds.
 */
export async function backupFiles(
  input: IBackupFilesInput,
): Promise<BackupResult> {
  const rootFailures = await checkRoots(
    input.sourceRoot,
    '<source>',
    input.backupRoot,
    '<backup>',
  );
  if (rootFailures.length > 0) return { ok: false, failures: rootFailures };

  const source = await inventoryFilesWithBytes(input.sourceRoot, input.files);
  if (!source.ok) return source;
  const receipt: IFileBackupReceipt = {
    format: 'mekstation-file-cutover-backup',
    formatVersion: 1,
    inventory: source.inventory,
  };
  const receiptBytes = serializeReceipt(receipt);
  const receiptProbe = await probeFile(input.backupRoot, BACKUP_RECEIPT_NAME);
  if (receiptProbe.state === 'failed') {
    return { ok: false, failures: [receiptProbe.failure] };
  }
  const receiptPresent = receiptProbe.state === 'present';
  if (
    receiptPresent &&
    Buffer.compare(
      Buffer.from(receiptProbe.bytes),
      Buffer.from(receiptBytes),
    ) !== 0
  ) {
    return {
      ok: false,
      failures: [
        {
          code: FileCutoverFailureCode.DestinationConflict,
          path: BACKUP_RECEIPT_NAME,
          detail: 'backup root already holds a different receipt',
        },
      ],
    };
  }

  const destination = filesRoot(input.backupRoot);
  const plan = await planCopy(destination, source.files);
  if (!plan.ok) return plan;
  const writeFailures = await writeAll(
    input.backupRoot,
    BACKUP_FILES_DIR,
    plan.toWrite,
  );
  if (writeFailures.length > 0) return { ok: false, failures: writeFailures };

  const sourceAfter = await inventoryFiles(input.sourceRoot, input.files);
  if (!sourceAfter.ok) return sourceAfter;
  const sourceDrift = reconcileInventories(
    source.inventory,
    sourceAfter.inventory,
  );
  if (!sourceDrift.clean) {
    return {
      ok: false,
      failures: reconciliationFailures(
        sourceDrift,
        FileCutoverFailureCode.SourceChanged,
      ),
    };
  }
  const copy = await inventoryFiles(destination, input.files);
  if (!copy.ok) return copy;
  const copyDrift = reconcileInventories(source.inventory, copy.inventory);
  if (!copyDrift.clean) {
    return {
      ok: false,
      failures: reconciliationFailures(
        copyDrift,
        FileCutoverFailureCode.BackupMismatch,
      ),
    };
  }

  if (!receiptPresent) {
    const failure = await writeNewFile(
      input.backupRoot,
      BACKUP_RECEIPT_NAME,
      receiptBytes,
    );
    if (failure) return { ok: false, failures: [failure] };
  }
  return {
    ok: true,
    receipt,
    copied: plan.toWrite.map((file) => file.record.path),
    alreadyPresent: plan.alreadyPresent,
  };
}

function isReceipt(value: unknown): value is IFileBackupReceipt {
  const receipt = value as Partial<IFileBackupReceipt> | null;
  if (typeof receipt !== 'object' || receipt === null) return false;
  if (receipt.format !== 'mekstation-file-cutover-backup') return false;
  if (receipt.formatVersion !== 1) return false;
  const inventory = receipt.inventory;
  if (typeof inventory !== 'object' || inventory === null) return false;
  if (!Array.isArray(inventory.records)) return false;
  if (!Array.isArray(inventory.unindexedReplayLogs)) return false;
  const kinds = new Set<string>(Object.values(FileRecordKind));
  return inventory.records.every(
    (record) =>
      typeof record === 'object' &&
      record !== null &&
      typeof record.path === 'string' &&
      kinds.has(record.kind) &&
      Number.isSafeInteger(record.size) &&
      typeof record.sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(record.sha256),
  );
}

/** Reads and verifies a backup: receipt shape plus every file's bytes. */
export async function verifyBackup(backupRoot: string): Promise<
  FileCutoverResult<{
    readonly receipt: IFileBackupReceipt;
    readonly files: readonly IInventoriedFile[];
  }>
> {
  const invalid = (detail: string) => ({
    ok: false as const,
    failures: [
      {
        code: FileCutoverFailureCode.InvalidReceipt,
        path: BACKUP_RECEIPT_NAME,
        detail,
      },
    ],
  });
  const probe = await probeFile(backupRoot, BACKUP_RECEIPT_NAME);
  if (probe.state === 'failed') return { ok: false, failures: [probe.failure] };
  if (probe.state === 'absent') return invalid('no receipt: backup unverified');
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(probe.bytes),
    );
  } catch {
    return invalid('receipt is not UTF-8 JSON');
  }
  if (!isReceipt(parsed)) return invalid('receipt shape not recognized');
  const stored = await inventoryFilesWithBytes(
    filesRoot(backupRoot),
    requestsFor(parsed.inventory),
  );
  if (!stored.ok) return stored;
  const drift = reconcileInventories(parsed.inventory, stored.inventory);
  if (!drift.clean) {
    return {
      ok: false,
      failures: reconciliationFailures(
        drift,
        FileCutoverFailureCode.BackupMismatch,
      ),
    };
  }
  return { ok: true, receipt: parsed, files: stored.files };
}

/**
 * Restores a verified backup into `targetRoot` at the original relative
 * paths. Absent files are created, identical files are left alone, and a
 * differing file fails the restore before anything is written. The target
 * is re-inventoried (shapes and index links included) and must match the
 * receipt exactly. Running it again is a no-op.
 */
export async function restoreFiles(
  input: IRestoreFilesInput,
): Promise<RestoreResult> {
  const rootFailures = await checkRoots(
    input.backupRoot,
    '<backup>',
    input.targetRoot,
    '<target>',
  );
  if (rootFailures.length > 0) return { ok: false, failures: rootFailures };
  const backup = await verifyBackup(input.backupRoot);
  if (!backup.ok) return backup;

  const plan = await planCopy(input.targetRoot, backup.files);
  if (!plan.ok) return plan;
  const writeFailures = await writeAll(input.targetRoot, '', plan.toWrite);
  if (writeFailures.length > 0) return { ok: false, failures: writeFailures };

  const restored = await inventoryFiles(
    input.targetRoot,
    requestsFor(backup.receipt.inventory),
  );
  if (!restored.ok) return restored;
  const drift = reconcileInventories(
    backup.receipt.inventory,
    restored.inventory,
  );
  if (!drift.clean) {
    return {
      ok: false,
      failures: reconciliationFailures(
        drift,
        FileCutoverFailureCode.RestoreMismatch,
      ),
    };
  }
  return {
    ok: true,
    inventory: restored.inventory,
    copied: plan.toWrite.map((file) => file.record.path),
    alreadyPresent: plan.alreadyPresent,
  };
}
