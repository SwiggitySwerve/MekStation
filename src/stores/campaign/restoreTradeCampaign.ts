import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { CampaignSaveSnapshot } from './campaignSaveState.types';

import { clearStoredClaim } from './campaignWindowCopies';
import { noteCampaignOnServer } from './storedRosterCopy';

/**
 * Restore the campaign after restoring the roster. When the trade began on a
 * saved copy the server can replace either part that no longer fits. An older
 * local edit must keep its pending-write marker.
 */
export function restoreTradeCampaign(
  id: string,
  before: Pick<
    CampaignSaveSnapshot,
    'dirty' | 'baseVersion' | 'campaignId' | 'legacyUnadopted'
  >,
  restore: () => void,
): void {
  const saved =
    !before.dirty &&
    !before.legacyUnadopted &&
    before.baseVersion > 0 &&
    before.campaignId === id;
  if (saved) noteCampaignOnServer();
  if (!writeIfRoom(restore) && saved) clearStoredClaim(id, 'pending-and-cache');
}
