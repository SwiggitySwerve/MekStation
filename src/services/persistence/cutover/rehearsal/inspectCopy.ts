/**
 * Read the working and rollback copies through the same gameplay readers.
 * Only counts, ids, verdicts and evidence hashes may leave this boundary.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';

import { CAMPAIGN_REPLICA_STREAM_TYPE } from '@/lib/campaign/replica/campaignReplicaTypes';
import { CAMPAIGN_COMBAT_OUTCOME_REPLACEMENT_TABLE } from '@/lib/multiplayer/server/history/CoordinatedOutcomeCorrectionTarget';

import type { ICopyPaths } from './prepareCopies';

import { verifyCopiedAccess } from '../access';
import {
  countSnapshotRecords,
  type IBrowserStoreSnapshot,
  type IReconciliationReport,
} from '../browser';
import {
  inventoryAndVerifyDelivery,
  type ICopiedDeliveryVerification,
} from '../delivery';
import { analyzeFileHistory, type IFileInventory } from '../files';
import {
  inspectSqliteHistories,
  type ISqliteHistoryReport,
  SqliteHistoryKind,
  SqliteHistoryIssueCode,
  inspectAndVerifyHostedContinuations,
} from '../histories';
import { replicaJournalOwner } from '../histories/journalHistories';
import {
  SqliteLinkKind,
  SqliteLinkStatus,
  SqliteLinkStore,
  type ISqliteLink,
  type ISqliteLinkInventory,
} from '../links';
import { SqliteLinkReader, text } from '../links/sqliteLinkReader';
import {
  CampaignJoinStatus,
  reconcileBrowserLinks,
  verifyBrowserContinuations,
} from '../reconcile';
import { inventorySqliteDatabase } from '../sqlite';
import { checkStandaloneDatabase } from '../sqlite/sqliteCopyFiles';
import {
  checkRecordedBattles,
  type IRehearsalBlocker,
} from './recordedBattles';
import { proof, readBrowserCopy } from './rehearsalSources';

export type BrowserRestore = (
  snapshot: IBrowserStoreSnapshot,
) => Promise<IReconciliationReport>;

function readOnly(file: string) {
  checkStandaloneDatabase(file);
  return new Database(file, { readonly: true, fileMustExist: true });
}

export async function withCopy<T>(
  paths: ICopyPaths,
  read: (handles: {
    campaign: Database.Database;
    matches?: Database.Database;
  }) => Promise<T>,
): Promise<T> {
  const campaign = readOnly(paths.campaign);
  let matches: Database.Database | undefined;
  try {
    if (paths.matches) matches = readOnly(paths.matches);
    return await read({ campaign, matches });
  } finally {
    matches?.close();
    campaign.close();
  }
}

function databaseSummary(
  db: Database.Database,
  store: string,
  issues: IRehearsalBlocker[],
) {
  const { inventory } = inventorySqliteDatabase(db);
  if (inventory.foreignKeyViolations > 0)
    issues.push({ code: 'foreign-key', id: store });
  if (inventory.integrity.length !== 1 || inventory.integrity[0] !== 'ok')
    issues.push({ code: 'integrity', id: store });
  return {
    contentHash: inventory.contentHash,
    schemaHash: inventory.schemaHash,
    tables: inventory.tables.length,
    rows: inventory.tables.reduce((n, t) => n + t.rowCount, 0),
    references: inventory.edges.reduce((n, e) => n + e.edgeCount, 0),
  };
}

/**
 * Receipts can survive deletion and older journals may have no receipt.
 * Neither proves that the owner intended to remove the campaign. Keep the
 * original findings and expose only the missing ID and the source of the
 * reference, never row keys that could include private owner or command IDs.
 */
function missingCampaigns(
  campaign: Database.Database,
  links: ISqliteLinkInventory,
  histories: ISqliteHistoryReport,
): IRehearsalBlocker[] {
  const issues: IRehearsalBlocker[] = [];
  for (const link of links.links)
    if (
      link.status === SqliteLinkStatus.Dangling &&
      (link.kind === SqliteLinkKind.RowToCampaign ||
        link.kind === SqliteLinkKind.MatchToCampaign)
    )
      issues.push({
        code: 'missing-campaign',
        id: link.targetId,
        reason: link.from.table,
      });

  const present = new Set(
    links.campaigns.map((campaign) => campaign.campaignId),
  );
  // Access, migration and solo evidence belongs to separate inspections.
  // Join only the campaign identities here. Keep credentials, row keys and
  // the contents of those records out of the link inventory.
  const reader = new SqliteLinkReader(SqliteLinkStore.Campaign, campaign);
  for (const table of [
    'campaign_grant',
    'campaign_participant_cursor',
    'campaign_public_applied_view',
    'campaign_authority_migration',
    CAMPAIGN_COMBAT_OUTCOME_REPLACEMENT_TABLE,
    'solo_operation_reviews',
    'solo_operation_staging',
  ]) {
    for (const row of reader.table(table).rows) {
      const id = text(row.cells.campaign_id);
      if (!id?.trim())
        issues.push({ code: 'sqlite-link', reason: 'unparseable-record' });
      else if (!present.has(id))
        issues.push({ code: 'missing-campaign', id, reason: table });
    }
  }

  for (const history of histories.histories) {
    if (history.kind !== SqliteHistoryKind.JournalStream) continue;
    // A rules stream can still name its campaign after its item stream is lost.
    const replica = history.streamType === CAMPAIGN_REPLICA_STREAM_TYPE;
    const id = replica
      ? replicaJournalOwner(history.streamId)?.campaignId
      : history.campaignId;
    if (id != null && !present.has(id))
      issues.push({
        code: 'missing-campaign',
        id,
        reason: replica ? CAMPAIGN_REPLICA_STREAM_TYPE : 'campaign-journal',
      });
  }
  return issues;
}

async function browserProof(
  snapshot: IBrowserStoreSnapshot,
  verify?: BrowserRestore,
) {
  if (!verify)
    throw new Error(
      'A browser copy requires an independent browser restore adapter.',
    );
  const counts = countSnapshotRecords(snapshot);
  const expected = snapshot.proof;
  const restored = await verify(snapshot);
  const exact =
    restored.exact &&
    restored.refusals.length === 0 &&
    restored.differences.length === 0 &&
    restored.actualProof === expected &&
    restored.expectedProof === expected &&
    proof(restored.expectedCounts) === proof(counts) &&
    proof(restored.actualCounts) === proof(counts);
  return {
    proof: expected,
    exact,
    records: counts.reduce((sum, item) => sum + item.count, 0),
  };
}

/** The summary is the only copy data exposed by the command-line report. */
interface ICopyInspection {
  readonly issues: IRehearsalBlocker[];
  readonly unconverted: string[];
  readonly summary: {
    campaign: ReturnType<typeof databaseSummary>;
    matches: ReturnType<typeof databaseSummary> | null;
    files: { proof: string; records: number; finished: number } | null;
    browser:
      | (Awaited<ReturnType<typeof browserProof>> & {
          linksHash: string;
          continuationHash: string;
          battles: number;
          localOnly: number;
        })
      | null;
    linkHash: string;
    delivery: Pick<ICopiedDeliveryVerification, 'proofHash' | 'counts'>;
    access: Pick<
      ReturnType<typeof verifyCopiedAccess>,
      'proofHash' | 'counts' | 'absentTables'
    >;
    designs: number;
    constructions: number;
    pilots: number;
    units: number;
    battles: number;
    campaigns: number;
    links: ISqliteLinkInventory['counts']['links'];
    absentLinks: (Pick<ISqliteLink, 'kind' | 'targetId'> &
      Pick<ISqliteLink['from'], 'store' | 'table' | 'rowHash'>)[];
    histories: Awaited<ReturnType<typeof inspectSqliteHistories>>['counts'];
    historyHash: string;
    soloResumed: number;
    hosted: { active: number; proofHash: string } | null;
  };
}

export async function inspectCopy(
  paths: ICopyPaths,
  handles: { campaign: Database.Database; matches?: Database.Database },
  inventory: IFileInventory | null,
  reopen?: BrowserRestore,
): Promise<ICopyInspection> {
  const issues: IRehearsalBlocker[] = [];
  const { campaign, matches } = handles;
  const databases = {
    campaign: databaseSummary(campaign, 'campaign', issues),
    matches: matches ? databaseSummary(matches, 'matches', issues) : null,
  };
  const files =
    paths.files && inventory
      ? await analyzeFileHistory(paths.files, inventory)
      : null;
  if (files && !files.clean) issues.push({ code: 'file-history' });
  const snapshot = paths.browser
    ? (await readBrowserCopy(paths.browser)).snapshot
    : null;
  const { links, delivery } = inventoryAndVerifyDelivery({
    ...handles,
    snapshot: snapshot ?? undefined,
  });
  if (!links) throw new Error('Expected a campaign link inventory.');
  // The individual readers distinguish review from confirmed loss. An
  // unattended rehearsal cannot decide an unresolved delivery either way.
  for (const issue of delivery.issues)
    issues.push({ code: 'delivery', reason: issue.code });
  const access = verifyCopiedAccess(handles);
  for (const issue of access.issues)
    issues.push({ code: 'access', reason: issue.code });
  for (const finding of links.findings)
    issues.push({ code: 'sqlite-link', reason: finding.code });
  for (const link of links.links)
    if (link.status === SqliteLinkStatus.Unchecked)
      issues.push({
        code: 'unchecked-link',
        id: link.targetId,
        reason: link.kind,
      });
  const { inspection: histories, continuations: hosted } = matches
    ? await inspectAndVerifyHostedContinuations({ campaign, matches })
    : {
        inspection: await inspectSqliteHistories(handles),
        continuations: null,
      };
  issues.push(...missingCampaigns(campaign, links, histories));
  // An old completed recording can still be reviewed without its rules.
  // Every other issue, including an unexplained discarded branch of a
  // completed match, needs resolution before the stores can switch.
  // Replica stream IDs contain private grant IDs. Only the history class
  // belongs in a diagnostic when the stream cannot be identified safely.
  const replicaIds = new Set(
    histories.histories
      .filter((h) => h.streamType === CAMPAIGN_REPLICA_STREAM_TYPE)
      .map((h) => h.id),
  );
  for (const { historyId, code: reason } of histories.issues)
    if (reason !== SqliteHistoryIssueCode.ProvenanceMissing)
      issues.push({
        code: 'sqlite-history',
        id: replicaIds.has(historyId)
          ? CAMPAIGN_REPLICA_STREAM_TYPE
          : historyId,
        reason,
      });
  for (const check of hosted?.checks ?? [])
    if (!check.verified)
      issues.push({
        code: 'hosted-continuation',
        id: check.matchId,
        reason: check.reason,
      });
  const joined = snapshot
    ? reconcileBrowserLinks({
        snapshot,
        sqlite: links,
        campaign,
        files: files ?? undefined,
      })
    : null;
  for (const blocker of joined?.blockers ?? [])
    issues.push({
      code: 'browser-link',
      reason: blocker.code,
      ...(blocker.id ? { id: blocker.id } : {}),
    });
  // The join proves that we kept these bytes. No SQLite source has accepted
  // responsibility for the campaign or confirmed the rules in that copy.
  const unconverted = (joined?.campaigns ?? [])
    .filter((c) => c.status === CampaignJoinStatus.BrowserOnly)
    .map((c) => c.campaignId);
  const local = snapshot
    ? await verifyBrowserContinuations(snapshot, { campaign })
    : null;
  if (local && !local.clean) {
    const refused = local.checks.filter((check) => !check.verified);
    if (!refused.length) issues.push({ code: 'browser-continuation' });
    for (const check of refused)
      issues.push({
        code: 'browser-continuation',
        id: check.matchId,
        reason: check.reason?.split(':', 1)[0],
      });
  }
  issues.push(...checkRecordedBattles(links, histories, files, joined));
  const browser = snapshot ? await browserProof(snapshot, reopen) : null;
  if (browser && !browser.exact) issues.push({ code: 'browser-restore' });
  return {
    issues,
    unconverted,
    summary: {
      ...databases,
      files: files
        ? {
            proof: proof(files),
            records: files.records.length,
            finished: files.records.filter(
              (r) => 'outcome' in r && r.outcome?.state === 'finished',
            ).length,
          }
        : null,
      browser:
        browser && joined && local
          ? {
              ...browser,
              linksHash: proof(joined),
              continuationHash: local.proofHash,
              battles: local.checks.length,
              localOnly: joined.preserved.length,
            }
          : null,
      linkHash: links.inventoryHash,
      delivery: { proofHash: delivery.proofHash, counts: delivery.counts },
      access: {
        proofHash: access.proofHash,
        counts: access.counts,
        absentTables: access.absentTables,
      },
      designs: links.designs.length,
      constructions: links.constructions.length,
      pilots: links.pilotInstances.length,
      units: links.unitInstances.length,
      battles: links.battles.length,
      campaigns: links.campaigns.length,
      links: links.counts.links,
      // Keep the source address joinable to the private inventory without
      // copying the primary key, which may include an owner or command id.
      absentLinks: links.links
        .filter((link) => link.status === SqliteLinkStatus.Absent)
        .map(({ kind, from: { store, table, rowHash }, targetId }) => ({
          kind,
          store,
          table,
          rowHash,
          targetId,
        })),
      histories: histories.counts,
      historyHash: histories.reportHash,
      soloResumed: histories.histories.filter(
        (h) => h.kind === SqliteHistoryKind.SoloBattle && h.resumable,
      ).length,
      hosted: hosted
        ? { active: hosted.checks.length, proofHash: hosted.proofHash }
        : null,
    },
  };
}
