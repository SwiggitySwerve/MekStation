/**
 * Journal-backed histories. The journal owner verifies the whole store
 * (quick and foreign-key checks, every event digest, every stream chain,
 * heads and command identities) before any stream is read. Each branch,
 * including rewind candidates, is then resolved and materialized by the
 * branch owner, which proves contiguous revisions and that every child is
 * anchored to the event its parent actually holds. A failed verification
 * makes every stream unreviewable: nothing is read past a refusal.
 *
 * @spec openspec/specs/event-store/spec.md
 */
import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';

import { isOpaqueGrantId } from '@/lib/campaign/grants/campaignGrantGuards';
import { campaignBranchSegmentReader } from '@/lib/campaign/rebuild/campaignBranchSegmentReader';
import { campaignReplicaItemStreamId } from '@/lib/campaign/replica/campaignReplicaCommittedRules';
import {
  CAMPAIGN_REPLICA_STREAM_TYPE,
  parseCampaignReplicaStreamId,
} from '@/lib/campaign/replica/campaignReplicaTypes';
import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';
import {
  materializeBranchPath,
  resolveBranchPath,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { openVerifiedSQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournalRecovery';

import type { ISqliteRecordRef } from '../links/sqliteLinkTypes';

import {
  integer,
  text,
  type SqliteLinkReader,
} from '../links/sqliteLinkReader';
import {
  digestOf,
  refusal,
  type SqliteHistoryCollector,
} from './historyCollector';
import {
  type ISqliteHistoryBranch,
  type ISqliteHistorySupersession,
  type ISqliteJournalVerdict,
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistoryProvenance,
  SqliteHistoryState,
} from './sqliteHistoryTypes';

const EVENTS = 'event_journal_events';
const HEADS = 'event_journal_stream_heads';
const BRANCHES = 'event_history_branches';
const EFFECTIVE = 'event_history_effective_heads';
const SUPERSESSIONS = 'event_history_supersessions';
const STREAM_TABLES = [EVENTS, HEADS, BRANCHES, EFFECTIVE, SUPERSESSIONS];
// In a verified journal these rows belong to streams already identified by
// their events or branches. After damage they can be the last surviving keys.
const RECOVERY_TABLES = [
  'event_journal_batches',
  'event_history_correction_leases',
  'event_history_artifact_manifests',
  'event_history_artifact_manifest_entries',
];

const streamKey = (type: string, id: string) => JSON.stringify([type, id]);

interface IStreamRows {
  readonly stream: IEventHistoryStreamRef;
  readonly refs: ISqliteRecordRef[];
  /** Head revision per branch, from `event_journal_stream_heads`. */
  readonly heads: Map<string, number>;
}

/** Every stream any journal or branch row names, with its own rows. */
function collectStreams(
  reader: SqliteLinkReader,
  damaged: boolean,
): Map<string, IStreamRows> {
  const streams = new Map<string, IStreamRows>();
  const entry = (type: string, id: string) => {
    const key = streamKey(type, id);
    let found = streams.get(key);
    if (!found) {
      found = {
        stream: { streamType: type, streamId: id },
        refs: [],
        heads: new Map(),
      };
      streams.set(key, found);
    }
    return found;
  };
  const tables = damaged
    ? [...STREAM_TABLES, ...RECOVERY_TABLES]
    : STREAM_TABLES;
  for (const name of tables) {
    for (const row of reader.table(name).rows) {
      const type = text(row.cells.stream_type);
      const id = text(row.cells.stream_id);
      if (type === null || id === null) continue;
      const found = entry(type, id);
      if (RECOVERY_TABLES.includes(name)) continue;
      if (name !== EVENTS) found.refs.push(row.ref);
      const branch = text(row.cells.branch_id);
      const revision = integer(row.cells.stream_revision);
      if (name === HEADS && branch !== null && revision !== null)
        found.heads.set(branch, revision);
    }
  }
  return streams;
}

/**
 * A damaged suffix can move a private grant into the apparent campaign ID.
 * Require one identifiable grant before using either replica key as evidence.
 */
export function replicaJournalOwner(
  streamId: string,
): { readonly campaignId: string; readonly itemStreamId: string } | null {
  const itemStreamId = campaignReplicaItemStreamId(streamId);
  const item = parseCampaignReplicaStreamId(itemStreamId, isOpaqueGrantId);
  if (!item) return null;
  return { campaignId: item.campaignId, itemStreamId };
}

async function verifyJournal(
  reader: SqliteLinkReader,
): Promise<{ journal: SQLiteEventJournal | null; failure: string | null }> {
  try {
    return {
      journal: await openVerifiedSQLiteEventJournal(reader.handle),
      failure: null,
    };
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause;
    return {
      journal: null,
      failure: cause ? `${refusal(error)} (${refusal(cause)})` : refusal(error),
    };
  }
}

/** Journal and branch histories of the campaign store, or null without one. */
export async function inspectJournalHistories(
  reader: SqliteLinkReader,
  out: SqliteHistoryCollector,
): Promise<ISqliteJournalVerdict | null> {
  if (
    ![...STREAM_TABLES, ...RECOVERY_TABLES, 'event_journal_store_state'].some(
      (name) => reader.has(name),
    )
  )
    return null;
  const { journal, failure } = await verifyJournal(reader);
  const streams = collectStreams(reader, failure !== null);
  if (failure !== null && streams.size === 0)
    out.issue(
      'campaign-journal',
      SqliteHistoryIssueCode.JournalUnverified,
      [],
      failure,
    );
  const branchStore = reader.has(BRANCHES)
    ? new SQLiteEventHistoryBranchStore(reader.handle)
    : null;
  const segments = journal ? campaignBranchSegmentReader(journal) : null;

  for (const { stream, refs, heads } of streams.values()) {
    const id = `${SqliteHistoryKind.JournalStream}:${stream.streamType}/${stream.streamId}`;
    if (failure !== null)
      out.issue(id, SqliteHistoryIssueCode.JournalUnverified, refs, failure);
    if (stream.streamType === CAMPAIGN_REPLICA_STREAM_TYPE) {
      const owner = replicaJournalOwner(stream.streamId);
      if (
        !owner ||
        !streams.has(streamKey(stream.streamType, owner.itemStreamId))
      )
        out.issue(
          id,
          SqliteHistoryIssueCode.LinkageMismatch,
          refs,
          'the replica stream does not identify an existing item stream',
        );
    }

    const branches: ISqliteHistoryBranch[] = [];
    const supersessions: ISqliteHistorySupersession[] = [];
    let effective: { branchId: string; generation: number } | null = null;
    let effectiveEvents: readonly { eventDigest: string }[] | null = null;
    let effectiveHead: string | null = null;

    if (branchStore) {
      try {
        const head = branchStore.readEffectiveHead(stream);
        if (head === null)
          throw new Error('The stream has no effective branch');
        effective = {
          branchId: head.branchId,
          generation: head.effectiveGeneration,
        };
        for (const fact of branchStore.readSupersessions(stream))
          supersessions.push({
            supersededBranchId: fact.supersededBranchId,
            replacementBranchId: fact.replacementBranchId,
            priorGeneration: fact.priorGeneration,
            replacementGeneration: fact.replacementGeneration,
          });
        for (const branch of branchStore.listBranches(stream)) {
          const revision = heads.get(branch.branchId) ?? branch.baseRevision;
          let headDigest = branch.baseDigest;
          let verified = false;
          if (segments) {
            try {
              const events = await materializeBranchPath(
                segments,
                resolveBranchPath(
                  branchStore,
                  stream,
                  branch.branchId,
                  revision,
                ),
              );
              headDigest = events.at(-1)?.eventDigest ?? branch.baseDigest;
              verified = true;
              if (branch.branchId === head.branchId) {
                effectiveEvents = events;
                effectiveHead = headDigest;
              }
            } catch (error) {
              out.issue(
                id,
                SqliteHistoryIssueCode.BranchIntegrity,
                refs,
                `branch ${branch.branchId}: ${refusal(error)}`,
              );
            }
          }
          branches.push({
            branchId: branch.branchId,
            parentBranchId: branch.parentBranchId,
            status: branch.status,
            baseRevision: branch.baseRevision,
            revision,
            headDigest,
            verified,
          });
        }
      } catch (error) {
        out.issue(
          id,
          SqliteHistoryIssueCode.EffectiveHeadInvalid,
          refs,
          refusal(error),
        );
      }
    }

    const reviewable = journal !== null && !out.blocking(id);
    out.histories.push({
      id,
      kind: SqliteHistoryKind.JournalStream,
      store: reader.store,
      streamType: stream.streamType,
      streamId: stream.streamId,
      campaignId:
        stream.streamType === CAMPAIGN_STREAM_TYPE ? stream.streamId : null,
      encounterId: null,
      refs,
      state: SqliteHistoryState.Open,
      eventCount: effectiveEvents?.length ?? 0,
      eventsSha256: effectiveEvents
        ? digestOf(effectiveEvents.map((event) => event.eventDigest))
        : null,
      headDigest: reviewable ? effectiveHead : null,
      effectiveBranchId: effective?.branchId ?? null,
      effectiveGeneration: effective?.generation ?? null,
      branches,
      supersessions,
      supersededEventCount: 0,
      reviewable,
      resumable: reviewable && effectiveEvents !== null,
      provenance: SqliteHistoryProvenance.NotApplicable,
    });
  }

  return {
    verified: journal !== null,
    eventCount: reader.table(EVENTS).rows.length,
    streamCount: streams.size,
  };
}
