/**
 * Inventory and reconciliation of an explicit list of carried files. The
 * inventory proves each file's exact bytes (size + SHA-256), its recognized
 * shape and every replay-index link; reconciliation compares two
 * inventories by path. See RULES.md §Inventory and §Reconciliation.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */

import type {
  FileCutoverResult,
  IFileCutoverFailure,
  IFileInventory,
  IFileReconciliation,
  IFileRecord,
  IFileRecordRequest,
} from '@/services/persistence/cutover/files/fileCutoverTypes';

import {
  FileCutoverFailureCode,
  FileRecordKind,
} from '@/services/persistence/cutover/files/fileCutoverTypes';

import { probeFile, checkRoot } from './fileCutoverIo';
import { aliasKey, checkRelativePath } from './fileCutoverPaths';
import { recognizeFileShape } from './fileCutoverShapes';

export interface IInventoriedFile {
  readonly record: IFileRecord;
  readonly bytes: Uint8Array;
}

export type InventoryResult = FileCutoverResult<{
  readonly inventory: IFileInventory;
  readonly files: readonly IInventoriedFile[];
}>;

const byPath = (a: { path: string }, b: { path: string }) =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0;

function aliasFailures(
  requests: readonly IFileRecordRequest[],
): IFileCutoverFailure[] {
  const failures: IFileCutoverFailure[] = [];
  const seen = new Map<string, string>();
  for (const request of requests) {
    const key = aliasKey(request.path);
    const prior = seen.get(key);
    if (prior !== undefined) {
      failures.push({
        code: FileCutoverFailureCode.Alias,
        path: request.path,
        detail:
          prior === request.path
            ? 'listed twice'
            : `names the same file as ${prior}`,
      });
    } else {
      seen.set(key, request.path);
    }
  }
  return failures;
}

function linkFailures(records: readonly IFileRecord[]): {
  failures: IFileCutoverFailure[];
  linked: Set<string>;
} {
  const kinds = new Map(records.map((record) => [record.path, record.kind]));
  const failures: IFileCutoverFailure[] = [];
  const linked = new Set<string>();
  for (const record of records) {
    if (record.summary.kind !== FileRecordKind.ReplayIndex) continue;
    for (const target of record.summary.linkedPaths) {
      const fail = (detail: string) =>
        failures.push({
          code: FileCutoverFailureCode.ManifestLink,
          path: record.path,
          detail: `${target}: ${detail}`,
        });
      if (linked.has(target)) fail('linked more than once');
      else if (kinds.get(target) !== FileRecordKind.ReplayLog) {
        fail(
          kinds.has(target)
            ? 'links to a file that is not a replay log'
            : 'links to a file outside the inventory',
        );
      }
      linked.add(target);
    }
  }
  return { failures, linked };
}

/**
 * Reads, hashes and recognizes every requested file under `root`. Any
 * unsafe path, alias, link, missing file, unrecognized shape or broken
 * index link fails the whole inventory.
 */
export async function inventoryFilesWithBytes(
  root: string,
  requests: readonly IFileRecordRequest[],
): Promise<InventoryResult> {
  const rootFailure = await checkRoot(root, '<root>');
  if (rootFailure) return { ok: false, failures: [rootFailure] };
  const failures: IFileCutoverFailure[] = [];
  for (const request of requests) {
    const unsafe = checkRelativePath(request.path);
    if (unsafe) failures.push(unsafe);
  }
  failures.push(...aliasFailures(requests));
  if (failures.length > 0) return { ok: false, failures };

  const files: IInventoriedFile[] = [];
  const identities = new Map<string, string>();
  for (const request of requests) {
    const probe = await probeFile(root, request.path);
    if (probe.state === 'failed') {
      failures.push(probe.failure);
      continue;
    }
    if (probe.state === 'absent') {
      failures.push({
        code: FileCutoverFailureCode.Missing,
        path: request.path,
        detail: 'file not found',
      });
      continue;
    }
    const prior = identities.get(probe.identity);
    if (prior !== undefined) {
      failures.push({
        code: FileCutoverFailureCode.Alias,
        path: request.path,
        detail: `same file as ${prior}`,
      });
      continue;
    }
    identities.set(probe.identity, request.path);
    const shape = recognizeFileShape(request.kind, request.path, probe.bytes);
    if (!shape.ok) {
      failures.push({
        code: FileCutoverFailureCode.UnrecognizedShape,
        path: request.path,
        detail: shape.detail,
      });
      continue;
    }
    files.push({
      bytes: probe.bytes,
      record: {
        path: request.path,
        kind: request.kind,
        size: probe.bytes.byteLength,
        sha256: probe.sha256,
        summary: shape.summary,
      },
    });
  }
  if (failures.length > 0) return { ok: false, failures };

  files.sort((a, b) => byPath(a.record, b.record));
  const records = files.map((file) => file.record);
  const links = linkFailures(records);
  if (links.failures.length > 0) {
    return { ok: false, failures: links.failures };
  }
  const unindexedReplayLogs = records
    .filter(
      (record) =>
        record.kind === FileRecordKind.ReplayLog &&
        !links.linked.has(record.path),
    )
    .map((record) => record.path);
  return { ok: true, inventory: { records, unindexedReplayLogs }, files };
}

/** Inventory without the file bytes. Read-only. */
export async function inventoryFiles(
  root: string,
  requests: readonly IFileRecordRequest[],
): Promise<FileCutoverResult<{ readonly inventory: IFileInventory }>> {
  const result = await inventoryFilesWithBytes(root, requests);
  return result.ok ? { ok: true, inventory: result.inventory } : result;
}

/** Compares two inventories by path, kind, size and SHA-256. Pure. */
export function reconcileInventories(
  expected: IFileInventory,
  actual: IFileInventory,
): IFileReconciliation {
  const actualByPath = new Map(
    actual.records.map((record) => [record.path, record]),
  );
  const expectedPaths = new Set(expected.records.map((record) => record.path));
  const matched: string[] = [];
  const missing: string[] = [];
  const changed: string[] = [];
  for (const record of expected.records) {
    const other = actualByPath.get(record.path);
    if (!other) missing.push(record.path);
    else if (
      other.kind !== record.kind ||
      other.size !== record.size ||
      other.sha256 !== record.sha256
    ) {
      changed.push(record.path);
    } else matched.push(record.path);
  }
  const unexpected = actual.records
    .map((record) => record.path)
    .filter((recordPath) => !expectedPaths.has(recordPath));
  return {
    matched,
    missing,
    unexpected,
    changed,
    clean: missing.length + unexpected.length + changed.length === 0,
  };
}

/** Requests that re-read exactly the files an inventory lists. */
export function requestsFor(
  inventory: IFileInventory,
): readonly IFileRecordRequest[] {
  return inventory.records.map(({ path, kind }) => ({ path, kind }));
}

/** Turns a non-clean reconciliation into failures with `code`. */
export function reconciliationFailures(
  reconciliation: IFileReconciliation,
  code: FileCutoverFailureCode,
): IFileCutoverFailure[] {
  return [
    ...reconciliation.missing.map((p) => ({
      code,
      path: p,
      detail: 'missing',
    })),
    ...reconciliation.changed.map((p) => ({
      code,
      path: p,
      detail: 'changed',
    })),
    ...reconciliation.unexpected.map((p) => ({
      code,
      path: p,
      detail: 'unexpected',
    })),
  ];
}
