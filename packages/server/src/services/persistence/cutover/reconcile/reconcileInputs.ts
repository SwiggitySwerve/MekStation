/**
 * Input checks. The snapshot is verified again by the browser inventory;
 * the SQLite inventory must hash to its own `inventoryHash`; the campaign
 * handle must hold exactly the rows the inventory read from the tables
 * this join reads; a file report is used only when it is clean.
 */
import type Database from 'better-sqlite3';

import {
  buildBrowserInventory,
  type IBrowserInventory,
} from '@/services/persistence/cutover/browser';

import type { IReconcileBlocker } from './reconcileTypes';

import { type IFileHistoryReport } from '../files';
import { type ISqliteLinkInventory, SqliteLinkStore } from '../links';
import { SqliteLinkReader } from '../links/sqliteLinkReader';
import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import { block } from './reconcileContext';
import { ReconcileBlockerCode } from './reconcileTypes';

/** Campaign-store tables this join reads rows from. */
const JOINED_TABLES: readonly string[] = [
  'custom_units',
  'unit_versions',
  'campaigns',
  'pilots',
];

type Sink = { readonly blockers: IReconcileBlocker[] };

export function verifySnapshot(
  sink: Sink,
  snapshot: unknown,
): IBrowserInventory | null {
  const built = buildBrowserInventory(
    snapshot as Parameters<typeof buildBrowserInventory>[0],
  );
  if (built.ok) return built.inventory;
  for (const refusal of built.refusals) {
    block(
      sink,
      ReconcileBlockerCode.SnapshotRefused,
      null,
      {},
      `${refusal.code} at ${refusal.location}`,
    );
  }
  return null;
}

export function verifySqliteInventory(
  sink: Sink,
  sqlite: ISqliteLinkInventory,
): boolean {
  const { inventoryHash, ...body } = sqlite;
  if (sha256Hex(canonicalJson(body)) !== inventoryHash) {
    block(
      sink,
      ReconcileBlockerCode.SqliteInventoryInvalid,
      null,
      {},
      'inventoryHash does not match the inventory',
    );
    return false;
  }
  if (!sqlite.stores.includes(SqliteLinkStore.Campaign)) {
    block(
      sink,
      ReconcileBlockerCode.SqliteInventoryInvalid,
      null,
      {},
      'the inventory did not read a campaign store',
    );
    return false;
  }
  return true;
}

/** Throws only for an unusable handle, as the link inventory does. */
export function assertUsableHandle(campaign: Database.Database): void {
  if (!campaign || typeof campaign.prepare !== 'function' || !campaign.open) {
    throw new Error('Supply an open campaign handle on the staging copy');
  }
}

/**
 * Opens nothing: reads the joined tables through the read-only link reader
 * and requires each digest to equal the inventory's.
 */
export function verifyCampaignHandle(
  sink: Sink,
  campaign: Database.Database,
  sqlite: ISqliteLinkInventory,
): SqliteLinkReader | null {
  const reader = new SqliteLinkReader(SqliteLinkStore.Campaign, campaign);
  const mismatched: string[] = [];
  for (const table of JOINED_TABLES) {
    const expected = sqlite.tables.find(
      (entry) =>
        entry.store === SqliteLinkStore.Campaign && entry.table === table,
    );
    const absent = sqlite.absentTables.some(
      (entry) =>
        entry.store === SqliteLinkStore.Campaign && entry.table === table,
    );
    const read = reader.table(table);
    const actual = reader.digestsRead().find((entry) => entry.table === table);
    const same = read.present
      ? expected !== undefined &&
        actual !== undefined &&
        expected.rowCount === actual.rowCount &&
        expected.contentHash === actual.contentHash
      : absent && expected === undefined;
    if (!same) mismatched.push(table);
  }
  if (mismatched.length === 0) return reader;
  block(
    sink,
    ReconcileBlockerCode.SqliteHandleMismatch,
    null,
    {},
    `campaign handle differs from the inventory in ${mismatched.join(', ')}`,
  );
  return null;
}

export function verifyFiles(
  sink: Sink,
  files: IFileHistoryReport | undefined,
): IFileHistoryReport | null {
  if (files === undefined) return null;
  if (files.clean !== true || files.input?.status !== 'matched') {
    const withIssues = files.records.filter((r) => r.issues.length > 0);
    block(
      sink,
      ReconcileBlockerCode.FilesReportNotClean,
      null,
      { files: withIssues.map((r) => r.path) },
      `input ${files.input?.status}, ${withIssues.length} record(s) with issues`,
    );
    return null;
  }
  return files;
}
