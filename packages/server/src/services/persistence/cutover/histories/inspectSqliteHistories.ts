/**
 * Read-only evidence for copied SQLite histories: journal streams with
 * their branches and rewinds, hosted match logs and metadata, and solo
 * campaign battle saves. Each history says whether it can be reviewed and,
 * separately, whether it can be continued. Problems become issues; only
 * unusable handles throw.
 *
 * Only the handles passed in are read. Statements of this folder go
 * through the link reader's read-only guard, and the owners it delegates
 * to only read. Nothing global is opened, written or checkpointed.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/event-store/spec.md
 */
import { SqliteLinkReader } from '../links/sqliteLinkReader';
import { SqliteLinkStore } from '../links/sqliteLinkTypes';
import { digestOf, SqliteHistoryCollector } from './historyCollector';
import { inspectHostedHistories } from './hostedHistories';
import { inspectJournalHistories } from './journalHistories';
import { inspectSoloHistories } from './soloHistories';
import {
  type ISqliteHistoryHandles,
  type ISqliteHistoryReport,
  SQLITE_HISTORY_REPORT_FORMAT,
  type SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistorySeverity,
} from './sqliteHistoryTypes';

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function tally<K extends string>(
  keys: readonly K[],
  values: readonly K[],
): Record<K, number> {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<
    K,
    number
  >;
  for (const value of values) counts[value] += 1;
  return counts;
}

export async function inspectSqliteHistories(
  handles: ISqliteHistoryHandles,
): Promise<ISqliteHistoryReport> {
  const { campaign: campaignDb, matches: matchDb } = handles;
  if (!campaignDb && !matchDb)
    throw new Error('Supply a campaign or match handle');
  if (campaignDb && campaignDb === matchDb)
    throw new Error('The campaign and match stores need separate handles');
  for (const db of [campaignDb, matchDb]) {
    if (db && !db.open) throw new Error('Every supplied handle must be open');
    if (db?.inTransaction)
      throw new Error(
        'Every supplied handle must be idle, outside a transaction',
      );
  }

  const campaign = campaignDb
    ? new SqliteLinkReader(SqliteLinkStore.Campaign, campaignDb)
    : null;
  const matches = matchDb
    ? new SqliteLinkReader(SqliteLinkStore.Matches, matchDb)
    : null;
  const out = new SqliteHistoryCollector();

  const journal = campaign
    ? await inspectJournalHistories(campaign, out)
    : null;
  if (campaign) inspectSoloHistories(campaign, out);
  if (matches) await inspectHostedHistories(matches, campaign, out);

  const readers = [campaign, matches].filter(
    (reader): reader is SqliteLinkReader => reader !== null,
  );
  const histories = [...out.histories].sort((a, b) => compare(a.id, b.id));
  const issues = [...out.issues].sort(
    (a, b) =>
      compare(a.historyId, b.historyId) ||
      compare(a.code, b.code) ||
      compare(a.detail, b.detail),
  );
  const blockedCodes = new Map<string, Set<SqliteHistoryIssueCode>>();
  for (const issue of issues) {
    if (issue.severity !== SqliteHistorySeverity.Blocking) continue;
    const codes = blockedCodes.get(issue.historyId) ?? new Set();
    codes.add(issue.code);
    blockedCodes.set(issue.historyId, codes);
  }
  const blocked = [...blockedCodes]
    .map(([historyId, codes]) => ({
      historyId,
      codes: [...codes].sort(compare),
    }))
    .sort((a, b) => compare(a.historyId, b.historyId));

  const body = {
    format: SQLITE_HISTORY_REPORT_FORMAT,
    stores: readers.map((reader) => reader.store),
    tables: readers
      .flatMap((reader) => reader.digestsRead())
      .sort((a, b) => compare(a.store, b.store) || compare(a.table, b.table)),
    journal,
    histories,
    issues,
    blocked,
    counts: {
      histories: tally(
        Object.values(SqliteHistoryKind),
        histories.map((history) => history.kind),
      ),
      reviewable: histories.filter((history) => history.reviewable).length,
      resumable: histories.filter((history) => history.resumable).length,
      issues: tally(
        Object.values(SqliteHistorySeverity),
        issues.map((issue) => issue.severity),
      ),
    },
    clean: blocked.length === 0,
  } as const;
  return { ...body, reportHash: digestOf(body) };
}
