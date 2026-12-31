import { sha256Sync } from '@/utils/events/hashUtils';

/** Optional proof of an ordinary save, separate from the campaign and replay. */
export const CAMPAIGN_CHANGES_HEADER = 'x-mekstation-campaign-changes';

/**
 * Where the log of a live co-op session stands, in the numbers of its frames.
 * Sent to the game master with a record, which has nothing from later on.
 */
export const CAMPAIGN_LOG_HEAD_HEADER = 'x-mekstation-campaign-log-head';
export const CAMPAIGN_WRITE_ID_HEADER = 'x-mekstation-write-id';
export const CAMPAIGN_WRITE_VERSION_HEADER = 'x-mekstation-write-version';
export const CAMPAIGN_WRITE_DIGEST_HEADER = 'x-mekstation-write-digest';

/** A trade can have several save ids when a later edit accompanied a retry. */
export interface ICampaignWriteSettlement {
  readonly outcome: 'stored' | 'spent';
  readonly spend: readonly string[];
}

/** The entire plain JSON submission, including pilot awards and the host fold. */
export function campaignWriteDigest(json: string): string {
  return sha256Sync(json);
}
