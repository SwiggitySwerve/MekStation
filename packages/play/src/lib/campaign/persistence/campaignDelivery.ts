import { sha256Sync } from '@/utils/events/hashUtils';

/** Optional proof of an ordinary save, separate from the campaign and replay. */
export const CAMPAIGN_CHANGES_HEADER = 'x-mekstation-campaign-changes';
export const CAMPAIGN_WRITE_ID_HEADER = 'x-mekstation-write-id';
export const CAMPAIGN_WRITE_VERSION_HEADER = 'x-mekstation-write-version';
export const CAMPAIGN_WRITE_DIGEST_HEADER = 'x-mekstation-write-digest';

/** The entire plain JSON submission, including pilot awards and the host fold. */
export function campaignWriteDigest(json: string): string {
  return sha256Sync(json);
}
