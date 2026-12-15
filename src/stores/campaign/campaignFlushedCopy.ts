import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';

import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import {
  deserializeCampaign as readBrowserCopy,
  serializeCampaign as writeBrowserCopy,
} from './useCampaignStore.persistence';

/**
 * Called only after the server row has proved which flush landed. Compare
 * what would be sent now with the flushed copy, including the separate
 * roster when present. A missing roster can be restored from that row.
 *
 * Browser persistence fills in defaults such as an empty daily audit.
 * Compare with the same round trip a reload performs so those defaults
 * alone never trigger another write. Browser-only review stamps aren't
 * part of the outgoing campaign.
 *
 * @spec openspec/specs/campaign-persistence/spec.md
 */
export function matchesFlushedCopy(
  live: ICampaign,
  roster: SerializedCampaignRosterState | undefined,
  stored: SerializedCampaignBody,
): boolean {
  if (
    roster &&
    toCanonicalJson(roster) !== toCanonicalJson(stored.rosterProjection)
  ) {
    return false;
  }
  const current = toCanonicalJson(serializeCampaign(live));
  const flushed = deserializeCampaignBody(stored);
  if (current === toCanonicalJson(serializeCampaign(flushed))) return true;
  const rehydrated = readBrowserCopy(
    writeBrowserCopy(flushed),
    new Map(),
    new Map(),
  );
  return current === toCanonicalJson(serializeCampaign(rehydrated));
}
