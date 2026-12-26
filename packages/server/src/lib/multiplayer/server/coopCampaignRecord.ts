/** The saved record of a co-op campaign, as this server may change it. */
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

/**
 * The co-op record as saved, or null when this server cannot write to it: no
 * readable record, or one without a campaign log, whose saved row can be behind
 * the shared state. The host's browser writes those.
 */
export function writableCoopRecord(
  campaignId: string,
): SerializedCampaign | null {
  if (!getSQLiteService().isInitialized()) return null;
  const marker = readCampaignMigrationMarker(campaignId);
  if (marker.kind !== 'ok' || marker.marker.state !== 'journal') return null;
  const stored = readCampaign(campaignId);
  return stored.kind === 'ok' ? stored.record : null;
}

/** Saves `body` over the record it was made from; throws when it is refused. */
export async function saveCoopRecord(
  record: SerializedCampaign,
  body: SerializedCampaignBody,
  occurredAt: string,
): Promise<void> {
  const saved = await saveCampaignRecordThroughJournal(
    new SQLiteEventJournal(getSQLiteService().getDatabase(), () =>
      new Date().toISOString(),
    ),
    {
      purpose: 'checkpoint',
      envelope: { ...record, body },
      baseVersion: record.version,
      hostInstanceId: getOrCreateHostInstanceId(),
      occurredAt,
    },
  );
  if (saved.kind !== 'ok')
    throw new Error(`The campaign was not saved: ${saved.kind}`);
}
