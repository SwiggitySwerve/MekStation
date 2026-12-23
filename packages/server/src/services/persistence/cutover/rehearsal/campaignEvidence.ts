/**
 * Name evidence left behind by a missing campaign without publishing private
 * row keys. Keep these joins outside the hashed inventories.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { CAMPAIGN_REPLICA_STREAM_TYPE } from '@/lib/campaign/replica/campaignReplicaTypes';
import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { replayRegistryForOpening } from '@/lib/events/replay/ReplayEventAcceptance';
import { CAMPAIGN_COMBAT_OUTCOME_REPLACEMENT_TABLE } from '@/lib/multiplayer/server/history/CoordinatedOutcomeCorrectionTarget';
import { parseStoredMatchLog } from '@/services/matchLog/MatchLogService';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import {
  isGameEvent,
  type IGameCreatedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { invalidBattleEventIndex } from '@/utils/gameplay/battleOpening';

import type { IRehearsalBlocker } from './recordedBattles';

import { isCommittedAction } from '../delivery/privateAuditLinks';
import {
  type ISqliteHistoryReport,
  SqliteHistoryKind,
  SqliteHistoryIssueCode,
} from '../histories';
import { replicaJournalOwner } from '../histories/journalHistories';
import {
  SqliteLinkKind,
  SqliteLinkStatus,
  SqliteLinkStore,
  type ISqliteLinkInventory,
} from '../links';
import { SqliteLinkReader, text } from '../links/sqliteLinkReader';

/**
 * A client report can preserve a reference but cannot authorize a launch.
 * Validate its version, match sequence and opening before using the ID.
 * Undefined means no campaign reference. Null means an unreadable report.
 */
function reportCampaignId(
  matchId: string | null,
  payload: string | null,
): string | null | undefined {
  if (!matchId || !payload) return null;
  try {
    const parsed = parseStoredMatchLog(payload);
    if (parsed.kind !== 'ok' || parsed.report.matchId !== matchId) return null;
    const { log } = parsed.report;
    if (
      !Array.isArray(log) ||
      !log.every(isGameEvent) ||
      invalidBattleEventIndex(matchId, log, false) !== -1
    )
      return null;
    const first = log[0];
    if (!first) return undefined;
    if (first.type !== GameEventType.GameCreated) return null;
    const opening = first.payload as IGameCreatedPayload;
    if (opening?.config?.campaignId == null) return undefined;
    replayRegistryForOpening(opening).upcast(first.type, 1, opening);
    return opening.config.campaignId;
  } catch {
    return null;
  }
}

/**
 * Receipts can survive deletion and older journals may have no receipt.
 * Neither proves that the owner intended to remove the campaign. Keep the
 * original findings and expose only the missing ID and the source of the
 * reference, never row keys that could include private owner or command IDs.
 */
export function campaignEvidenceBlockers(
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
  function checkOwner(id: string | null, table: string): void {
    if (!id?.trim())
      issues.push({
        code: 'sqlite-link',
        id: table,
        reason: 'unparseable-record',
      });
    else if (!present.has(id))
      issues.push({ code: 'missing-campaign', id, reason: table });
  }
  // Access, migration, assignment and solo evidence have separate inspections.
  // Join only the campaign identities here. Keep credentials, row keys and
  // the contents of those records out of the link inventory.
  const reader = new SqliteLinkReader(SqliteLinkStore.Campaign, campaign);
  for (const { cells } of reader.table('match_logs').rows) {
    const id = reportCampaignId(text(cells.id), text(cells.payload));
    if (id !== undefined) checkOwner(id, 'match_logs');
  }
  for (const table of [
    'campaign_grant',
    'campaign_participant_cursor',
    'campaign_public_applied_view',
    'campaign_authority_migration',
    'campaign_unit_assignment',
    CAMPAIGN_COMBAT_OUTCOME_REPLACEMENT_TABLE,
    'solo_operation_reviews',
    'solo_operation_staging',
  ]) {
    for (const row of reader.table(table).rows)
      checkOwner(text(row.cells.campaign_id), table);
  }
  // A rejected request may target a campaign that never existed. A session
  // identifier alone does not establish a campaign's identity either.
  for (const table of [
    'delivery_epoch',
    'delivery_generation',
    'action_audit',
  ]) {
    for (const row of reader.table(table).rows) {
      if (table === 'action_audit' && !isCommittedAction(row)) continue;
      const type = text(row.cells.stream_type);
      const streamId = text(row.cells.stream_id);
      if (type === CAMPAIGN_STREAM_TYPE) checkOwner(streamId, table);
      else if (type === CAMPAIGN_REPLICA_STREAM_TYPE)
        checkOwner(
          streamId ? (replicaJournalOwner(streamId)?.campaignId ?? null) : null,
          table,
        );
    }
  }

  const replicaIds = new Map<string, string>();
  const journalOwners = new Set<string>();
  for (const history of histories.histories) {
    if (history.kind !== SqliteHistoryKind.JournalStream) continue;
    // A rules stream can still name its campaign after its item stream is lost.
    const replica = history.streamType === CAMPAIGN_REPLICA_STREAM_TYPE;
    const id = replica
      ? replicaJournalOwner(history.streamId)?.campaignId
      : history.campaignId;
    if (replica) replicaIds.set(history.id, id ?? CAMPAIGN_REPLICA_STREAM_TYPE);
    if (id != null) {
      journalOwners.add(id);
      checkOwner(
        id,
        replica ? CAMPAIGN_REPLICA_STREAM_TYPE : 'campaign-journal',
      );
    }
  }
  // The ordinary entity index repeats its journal's owner. A detached
  // reference can be the only evidence left after the stream is lost.
  for (const { cells } of reader.table('event_journal_entity_refs').rows) {
    if (text(cells.entity_type) !== CAMPAIGN_STREAM_TYPE) continue;
    const id = text(cells.entity_id);
    if (!id || !journalOwners.has(id))
      checkOwner(id, 'event_journal_entity_refs');
  }
  // An old completed recording can still be reviewed without its rules.
  // Every other issue, including an unexplained discarded branch of a
  // completed match, needs resolution before the stores can switch.
  // Replica stream IDs contain private grant IDs. Only the history class
  // belongs in a diagnostic when the stream cannot be identified safely.
  for (const { historyId, code: reason } of histories.issues)
    if (reason !== SqliteHistoryIssueCode.ProvenanceMissing)
      issues.push({
        code: 'sqlite-history',
        id: replicaIds.get(historyId) ?? historyId,
        reason,
      });
  return issues;
}
