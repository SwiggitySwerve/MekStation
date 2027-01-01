/**
 * Legacy campaign adoption.
 *
 * Real campaigns already live in browsers. When such a copy first meets a
 * server that has never heard of it, adoption makes this server its source
 * instance as a JOURNAL-NATIVE campaign: the row, the genesis the create path
 * appends (a `CampaignSnapshotPublished` of the copy's authoritative
 * projection at sequence 0 under the `system` principal) and a journal-native
 * cutover marker, in one transaction.
 *
 * The journal-native marker records no imported baseline, so D10's snapshot
 * rollback does not apply to an adopted campaign.
 *
 * `campaignAdoptionOffer` decides whether the browser offers adoption.
 */

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { isCampaignJournalAuthorityEnabled } from '@/lib/campaign/sync/campaignJournalAuthorityEnabled';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { adoptLegacyCampaignRecord } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { getOrCreateHostInstanceId } from './campaignHostInstance';
import { logForNewRecord } from './campaignLogWithoutMarker';
import {
  saveCampaignRecordThroughJournal,
  type CampaignRecordJournalSaveResult,
} from './campaignRecordJournalSave';

/** Server already holds this campaign — adoption is not what is needed. */
export const CAMPAIGN_ALREADY_ADOPTED_REASON = 'campaign-already-adopted';

/** Read and write access to the campaign's cutover marker. */
export interface ICampaignMarkerIo {
  readonly read: (campaignId: string) => ICampaignCutoverMarker | null;
  readonly write: (marker: ICampaignCutoverMarker) => void;
}

/**
 * Creates the record of a browser-held campaign, and with journal authority
 * on, its log. A log outlives a deleted campaign: it goes on with a checkpoint
 * of this copy, as for a save that creates the campaign again. What it goes on
 * from is `logForNewRecord`'s answer: for `unsettled` nothing is written,
 * because a host would go on from that log and not from this copy, and for
 * `kept` only the row is.
 */
export async function maybeAdoptLegacyCampaign(
  envelope: SerializedCampaign,
): Promise<CampaignRecordJournalSaveResult> {
  const db = getSQLiteService().getDatabase();
  const log = logForNewRecord(db, envelope.campaignId);
  if (log === 'unsettled') return { kind: 'unsettled-log' };
  if (!isCampaignJournalAuthorityEnabled() || log === 'kept')
    return adoptLegacyCampaignRecord(envelope);

  const occurredAt = new Date().toISOString();
  return saveCampaignRecordThroughJournal(
    new SQLiteEventJournal(db, () => occurredAt),
    {
      purpose: 'genesis',
      envelope,
      baseVersion: 0,
      hostInstanceId: getOrCreateHostInstanceId(db),
      occurredAt,
      origin: 'legacy-adoption',
    },
  );
}
