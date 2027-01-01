/**
 * What a campaign's log is when no marker says that it counts, decided once
 * for every writer that would create a record beside it or go on from it.
 */

import type Database from 'better-sqlite3';

import {
  CAMPAIGN_AUTHORITY_BLOCKED_REASONS,
  type CampaignAuthorityMode,
} from '@/lib/campaign/authority/campaignAuthorityMode';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SourceCommandPrefix } from '@/lib/events/journal/SourceCommandIds';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import type { ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';

import { createJournalNativeMarker } from './campaignAuthorityMigration';
import { campaignStreamRef, hasJournalStream } from './campaignLaunchHead';
import { resolveStoredCampaignAuthority } from './resolveCampaignAuthorityFromStores';

/** Why nothing is stored beside an `unsettled` log, for the player. */
export const UNSETTLED_LOG_MESSAGE =
  'This copy may be missing earlier campaign orders. The server kept the original history and left your copy unchanged.';

/** Throws when the log is there: the resolver calls one it failed to read missing. */
export function requireLogRead(
  db: Database.Database,
  campaignId: string,
  authority: CampaignAuthorityMode,
): void {
  if (
    authority.kind === 'blocked' &&
    authority.reason ===
      CAMPAIGN_AUTHORITY_BLOCKED_REASONS.journalStreamMissing &&
    hasJournalStream(db, campaignStreamRef(campaignId))
  )
    throw new Error(`The log of campaign ${campaignId} could not be read`);
}

/**
 * The log of a campaign without a marker. `stopped-import`: its one entry is
 * the first one of an import or a creation, which could once stop before the
 * marker. `no-orders`: other entries, none of which changed the money, date,
 * forces, pilots, contracts or salvage; a snapshot orders nothing. `damaged`
 * also when the log goes on from another branch. Throws when it could not be
 * read.
 */
export function readLogWithoutMarker(
  db: Database.Database,
  campaignId: string,
): 'none' | 'stopped-import' | 'no-orders' | 'orders' | 'damaged' {
  const stream = campaignStreamRef(campaignId);
  if (!hasJournalStream(db, stream)) return 'none';
  const branches = new SQLiteEventHistoryBranchStore(db);
  if (
    readEffectiveStreamHead(db, branches, stream).branchId !==
    ROOT_EVENT_BRANCH_ID
  )
    return 'damaged';
  const authority = resolveStoredCampaignAuthority(db, campaignId, {
    kind: 'ok',
    marker: createJournalNativeMarker(campaignId),
  });
  requireLogRead(db, campaignId, authority);
  if (authority.kind !== 'journal') return 'damaged';
  const entries = db
    .prepare(
      `SELECT command_id AS commandId, payload_json AS payload
         FROM event_journal_events
        WHERE stream_type = ? AND stream_id = ?
        ORDER BY stream_revision`,
    )
    .all(stream.streamType, stream.streamId) as {
    readonly commandId: string;
    readonly payload: string;
  }[];
  if (
    entries.length === 1 &&
    entries[0]?.commandId === `${SourceCommandPrefix.Genesis}${campaignId}`
  )
    return 'stopped-import';
  const state = createEmptyCampaignState(campaignId);
  return entries.some(({ payload }) => {
    const { campaignEvent } = JSON.parse(payload) as ICampaignJournalEnvelope;
    return (
      campaignEvent.type !== 'CampaignSnapshotPublished' &&
      applyCampaignEvent(state, campaignEvent) !== state
    );
  })
    ? 'orders'
    : 'no-orders';
}

/**
 * What a record that is about to be created finds. `new`: it may start a log.
 * `marked` and `stopped-import`: it goes on with that log. `kept`: a marker
 * that names a damaged or missing log, or an imported baseline, and stays.
 * `unsettled`: any other log without a marker. With no saved record, even its
 * snapshots can hold what the arriving copy lacks. The live host of this
 * very log may continue it from its opening, or from a known order.
 */
export function logForNewRecord(
  db: Database.Database,
  campaignId: string,
  host?: { readonly foldSequence?: number },
):
  | 'new'
  | 'marked'
  | 'stopped-import'
  | 'kept'
  | 'unsettled'
  | 'host-opening'
  | 'host-orders' {
  const read = readCampaignMigrationMarker(campaignId, db);
  if (read.kind === 'not_found') {
    const log = readLogWithoutMarker(db, campaignId);
    if (log === 'none') return 'new';
    if (host && log === 'no-orders') return 'host-opening';
    if (host?.foldSequence !== undefined && log === 'orders')
      return 'host-orders';
    return log === 'stopped-import' ? log : 'unsettled';
  }
  if (resolveStoredCampaignAuthority(db, campaignId, read).kind === 'journal')
    return 'marked';
  return read.kind === 'ok' &&
    (read.marker.state === 'journal' || read.marker.importedBaseline !== null)
    ? 'kept'
    : 'new';
}
