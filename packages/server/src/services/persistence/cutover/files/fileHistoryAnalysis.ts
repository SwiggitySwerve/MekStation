/**
 * Read-only semantic reconciliation of a prepared copy. Re-reads exactly
 * the files an inventory lists, proves they still equal it, then checks
 * each history with its existing owner: replay logs and snapshot events
 * through `fileHistoryEvents`, vault exports through the bundle owner.
 * Nothing is written, converted or activated. See RULES.md §History
 * analysis.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/vault-sync/spec.md
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */

import path from 'node:path';

import type {
  IFileInventory,
  IFileRecord,
} from '@/services/persistence/cutover/files/fileCutoverTypes';
import type {
  FileHistoryRecord,
  IFileHistoryIssue,
  IFileHistoryReport,
  IReplayLogHistory,
} from '@/services/persistence/cutover/files/fileHistoryTypes';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { FileRecordKind } from '@/services/persistence/cutover/files/fileCutoverTypes';
import { FileHistoryStatus } from '@/services/persistence/cutover/files/fileHistoryTypes';
import {
  isBundleVersionCompatible,
  parseBundle,
  validateBundleMetadata,
} from '@/services/vault/BundleService';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { deserializeEvent } from '@/utils/gameplay/gameEvents/serialization';

import type { IInventoriedFile } from './fileCutoverInventory';

import {
  inventoryFilesWithBytes,
  reconcileInventories,
  requestsFor,
} from './fileCutoverInventory';
import { analyzeEventHistory, historyIssue } from './fileHistoryEvents';

/** Most decisive first: a record reports its highest-ranked issue. */
const STATUS_RANK: readonly FileHistoryStatus[] = [
  FileHistoryStatus.UnresolvedVersion,
  FileHistoryStatus.IncompleteOpening,
  FileHistoryStatus.Blocked,
  FileHistoryStatus.WrongMatch,
  FileHistoryStatus.CrossLink,
  FileHistoryStatus.Gap,
  FileHistoryStatus.Ambiguous,
  FileHistoryStatus.InvalidExport,
];

export const FILE_HISTORY_LIMITS: readonly string[] = Object.freeze([
  'Review-exact only: stateDigest is the replay surface digest of the admitted event history. No session is hydrated and no seeded continuation is proven.',
  `Producers above ${REPLAY_FIDELITY_READER_MAX_VERSION} are unresolved; the viewer refuses them with reload-required.`,
  'Snapshot events are bound as simulation-report-jsonl lines because no snapshot source format is registered; SnapshotManager.loadSnapshot is path-based and is not invoked.',
  'Vault exports are checked at metadata level by the bundle owner; payload items, signatures and item links are verified by the import owner at import time.',
  'Empty logs and snapshots are preserved and reported as empty, not verified.',
]);

interface IIndexLink {
  readonly indexPath: string;
  readonly replaySource: string;
  readonly entrySeed: number | null;
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function statusOf(
  issues: readonly IFileHistoryIssue[],
  empty: boolean,
): FileHistoryStatus {
  for (const status of STATUS_RANK) {
    if (issues.some((issue) => issue.status === status)) return status;
  }
  return empty ? FileHistoryStatus.Empty : FileHistoryStatus.Verified;
}

function base(record: IFileRecord) {
  return { path: record.path, size: record.size, sha256: record.sha256 };
}

/** Index entries by linked log path. The inventory already proved each link. */
function indexLinks(files: readonly IInventoriedFile[]) {
  const links = new Map<string, IIndexLink>();
  for (const { record, bytes } of files) {
    if (record.summary.kind !== FileRecordKind.ReplayIndex) continue;
    const entries = JSON.parse(decoder.decode(bytes)) as Record<
      string,
      unknown
    >[];
    record.summary.linkedPaths.forEach((linked, index) => {
      const seed = entries[index].seed;
      links.set(linked, {
        indexPath: record.path,
        replaySource: String(entries[index].replaySource),
        entrySeed: typeof seed === 'number' ? seed : null,
      });
    });
  }
  return links;
}

function stripExtension(filePath: string, extension: string) {
  return filePath.slice(0, filePath.length - extension.length);
}

function analyzeReplayLog(
  file: IInventoriedFile,
  link: IIndexLink | undefined,
): IReplayLogHistory {
  const { record } = file;
  const ndjson = decoder.decode(file.bytes);
  const events = ndjson
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => deserializeEvent(line));
  const matchId = stripExtension(path.posix.basename(record.path), '.jsonl');
  const history = analyzeEventHistory({
    events,
    ndjson,
    streamId: link
      ? `${link.replaySource}/${matchId}`
      : stripExtension(record.path, '.jsonl'),
    expectedMatchId: matchId,
  });
  const issues = [...history.issues];
  if (link) {
    const directory = path.posix.dirname(link.indexPath);
    const relative =
      directory === '.' ? record.path : record.path.slice(directory.length + 1);
    const segments = relative.split('/');
    if (segments.length !== 2 || segments[0] !== link.replaySource) {
      issues.push(
        historyIssue(FileHistoryStatus.CrossLink, 'partition-mismatch'),
      );
    }
    const recorded = history.stream?.recordedSeed ?? null;
    if (
      link.entrySeed !== null &&
      recorded !== null &&
      link.entrySeed !== recorded
    ) {
      issues.push(historyIssue(FileHistoryStatus.CrossLink, 'seed-mismatch'));
    }
  }
  return {
    kind: FileRecordKind.ReplayLog,
    ...base(record),
    status: statusOf(issues, events.length === 0),
    issues,
    indexedBy: link
      ? { indexPath: link.indexPath, replaySource: link.replaySource }
      : null,
    stream: history.stream,
    outcome: history.outcome,
  };
}

function analyzeSnapshot(file: IInventoriedFile): FileHistoryRecord {
  const { record } = file;
  const snapshot = JSON.parse(decoder.decode(file.bytes)) as {
    readonly seed: number;
    readonly events: readonly IGameEvent[];
    readonly violations: readonly unknown[];
  };
  const history = analyzeEventHistory({
    events: snapshot.events,
    ndjson: snapshot.events.map((event) => JSON.stringify(event)).join('\n'),
    streamId: stripExtension(record.path, '.json'),
    expectedMatchId: null,
  });
  const issues = [...history.issues];
  const named = /^(\d+)_/.exec(path.posix.basename(record.path));
  if (!named || Number(named[1]) !== snapshot.seed) {
    issues.push(historyIssue(FileHistoryStatus.CrossLink, 'filename-seed'));
  }
  const recorded = history.stream?.recordedSeed ?? null;
  if (recorded !== null && recorded !== snapshot.seed) {
    issues.push(historyIssue(FileHistoryStatus.CrossLink, 'seed-mismatch'));
  }
  return {
    kind: FileRecordKind.SimulationSnapshot,
    ...base(record),
    status: statusOf(issues, snapshot.events.length === 0),
    issues,
    seed: snapshot.seed,
    violationCount: snapshot.violations.length,
    stream: history.stream,
    outcome: history.outcome,
  };
}

function analyzeVaultExport(file: IInventoriedFile): FileHistoryRecord {
  const { metadata } = parseBundle(decoder.decode(file.bytes));
  const versionCompatible = isBundleVersionCompatible(metadata.version);
  const otherErrors =
    validateBundleMetadata(metadata).length - (versionCompatible ? 0 : 1);
  const issues = [
    ...(versionCompatible
      ? []
      : [historyIssue(FileHistoryStatus.UnresolvedVersion, 'bundle-version')]),
    ...(otherErrors > 0
      ? [historyIssue(FileHistoryStatus.InvalidExport, 'bundle-metadata')]
      : []),
  ];
  return {
    kind: FileRecordKind.VaultBundle,
    ...base(file.record),
    status: statusOf(issues, false),
    issues,
    bundleVersion: metadata.version,
    appVersion:
      typeof metadata.appVersion === 'string' ? metadata.appVersion : null,
    contentType: metadata.contentType,
    itemCount: metadata.itemCount,
    versionCompatible,
  };
}

/** One match id claimed by more than one replay log is ambiguous everywhere. */
function withDuplicateMatches(
  records: readonly FileHistoryRecord[],
): FileHistoryRecord[] {
  const owners = new Map<string, number>();
  for (const record of records) {
    if (record.kind !== FileRecordKind.ReplayLog || !record.stream) continue;
    const id = record.stream.matchId;
    owners.set(id, (owners.get(id) ?? 0) + 1);
  }
  return records.map((record) => {
    if (
      record.kind !== FileRecordKind.ReplayLog ||
      !record.stream ||
      (owners.get(record.stream.matchId) ?? 0) < 2
    )
      return record;
    const issues = [
      ...record.issues,
      historyIssue(FileHistoryStatus.Ambiguous, 'duplicate-match-id'),
    ];
    return { ...record, issues, status: statusOf(issues, false) };
  });
}

function countStatuses(records: readonly FileHistoryRecord[]) {
  const counts = Object.fromEntries(
    Object.values(FileHistoryStatus).map((status) => [status, 0]),
  ) as Record<FileHistoryStatus, number>;
  for (const record of records) counts[record.status] += 1;
  return counts;
}

function report(
  input: IFileHistoryReport['input'],
  records: readonly FileHistoryRecord[],
): IFileHistoryReport {
  return {
    format: 'mekstation-file-history-analysis',
    formatVersion: 1,
    input,
    records,
    counts: countStatuses(records),
    clean:
      input.status === 'matched' &&
      records.every(
        (record) =>
          record.status === FileHistoryStatus.Verified ||
          record.status === FileHistoryStatus.Empty,
      ),
    readerMaxProducerVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
    limits: FILE_HISTORY_LIMITS,
  };
}

/**
 * Analyzes the copy under `root` against the inventory it was prepared
 * from. Read-only. A copy that no longer matches the inventory, or cannot
 * be read, yields no records and an unclean report.
 */
export async function analyzeFileHistory(
  root: string,
  inventory: IFileInventory,
): Promise<IFileHistoryReport> {
  const current = await inventoryFilesWithBytes(root, requestsFor(inventory));
  if (!current.ok) {
    return report({ status: 'unreadable', failures: current.failures }, []);
  }
  const reconciliation = reconcileInventories(inventory, current.inventory);
  if (!reconciliation.clean) {
    return report({ status: 'changed', ...reconciliation }, []);
  }
  const links = indexLinks(current.files);
  const records = current.files.map((file): FileHistoryRecord => {
    switch (file.record.kind) {
      case FileRecordKind.ReplayLog:
        return analyzeReplayLog(file, links.get(file.record.path));
      case FileRecordKind.SimulationSnapshot:
        return analyzeSnapshot(file);
      case FileRecordKind.VaultBundle:
        return analyzeVaultExport(file);
      case FileRecordKind.ReplayIndex:
        return {
          kind: FileRecordKind.ReplayIndex,
          ...base(file.record),
          status: FileHistoryStatus.Verified,
          issues: [],
          entryCount:
            file.record.summary.kind === FileRecordKind.ReplayIndex
              ? file.record.summary.entryCount
              : 0,
        };
      default:
        throw new Error('unreachable file kind');
    }
  });
  return report({ status: 'matched' }, withDuplicateMatches(records));
}
