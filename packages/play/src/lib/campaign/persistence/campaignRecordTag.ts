import { sha256Sync } from '@/utils/events/hashUtils';

/** A failed creation may remove only the exact record its PUT returned.
 * A different campaign can reuse both the same id and the same version. */
export function campaignRecordTag(payload: string): string {
  return `"${sha256Sync(payload)}"`;
}
