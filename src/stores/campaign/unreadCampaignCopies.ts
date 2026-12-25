/**
 * Older versions left copies in a player's browser and campaigns that nothing
 * reads: the whole campaign once more under `campaign-<id>`, and the wrecks'
 * records of each battle twice more (`unreadSalvageRecords.ts`). They are
 * deleted here, and only once the server has confirmed a save of exactly what
 * the page holds.
 */
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import { withoutUnreadRecords } from '@/lib/campaign/salvage/unreadSalvageRecords';
import { safeGetItem, safeRemoveItem } from '@/stores/utils/clientSafeStorage';
import { logger } from '@/utils/logger';

import { isSameCampaignContent } from './campaignFlushedCopy';
import {
  getCampaignStoreForRoster,
  installProjectedServerCampaign,
} from './campaignStoreAccessor';
import { holdsForeignEdits } from './campaignWindowCopies';

const oldCopyKey = (campaignId: string): string => `campaign-${campaignId}`;

/**
 * Whether the key holds the copy that every save wrote until 5df4845ba7: the
 * campaign as `state`, without the version a store writes beside its state.
 */
function hasOldCopy(campaignId: string): boolean {
  const raw = safeGetItem(oldCopyKey(campaignId));
  if (raw === null) return false;
  try {
    const { state, version } = JSON.parse(raw) as {
      state?: Partial<SerializedCampaignBody> | null;
      version?: unknown;
    };
    return (
      version === undefined &&
      state?.id === campaignId &&
      typeof state.name === 'string' &&
      typeof state.currentDate === 'string'
    );
  } catch {
    return false;
  }
}

let stopWaiting: (() => void) | null = null;

/**
 * Deletes the copies of the open campaign, `confirmed` being the record the
 * server answered a save of this page with. `held` is what a save would send
 * now, or null while the page has or waits for anything the record has not.
 *
 * Without the copies the campaign is no edited one, so nothing is marked
 * unsaved and no save follows; the server gets it with the next change. Each of
 * the two steps leaves a whole campaign, and the next save does what one that
 * was interrupted or refused has left.
 */
export function dropUnreadCopies(
  confirmed: SerializedCampaign,
  held: () => SerializedCampaignBody | null,
): void {
  stopWaiting?.();
  stopWaiting = null;
  try {
    const store = getCampaignStoreForRoster();
    const { campaign, dayAdvanceInFlight } = store?.getState() ?? {};
    if (!store || campaign?.id !== confirmed.campaignId) return;
    const lighter = withoutUnreadRecords(campaign);
    const oldCopy = hasOldCopy(campaign.id);
    if (lighter === campaign && !oldCopy) return;
    if (dayAdvanceInFlight) {
      // A day that fails goes back to the very campaign it started from.
      stopWaiting = store.subscribe((next) => {
        if (!next.dayAdvanceInFlight) dropUnreadCopies(confirmed, held);
      });
      return;
    }
    if (holdsForeignEdits(campaign.id)) return;
    const body = held();
    if (!body || !isSameCampaignContent(body, confirmed.body)) return;
    // First, as it makes room for the write that follows.
    if (oldCopy) safeRemoveItem(oldCopyKey(campaign.id));
    if (lighter !== campaign) installProjectedServerCampaign(store, lighter);
  } catch (error) {
    // The save stands all the same.
    logger.warn('Unread copies of a campaign could not be deleted', error);
  }
}
