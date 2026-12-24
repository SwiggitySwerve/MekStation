/**
 * A co-op guest's campaign pages read what the live stream does not carry from
 * the host's saved record: offers, units, repairs, salvage, parts and the GM's
 * corrections to them. Each change on the stream re-reads the record.
 */
import { useEffect } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

/** Re-read a guest's campaign record whenever the host's state changes. */
export function useGuestRecordRefresh(campaign: ICampaign | null): void {
  const hostState = useCampaignMirrorStore((state) => state.campaign);
  const guestCampaignId =
    campaign?.coopSession?.mode === 'guest' ? campaign.id : undefined;

  useEffect(() => {
    if (!guestCampaignId || !hostState) return;
    void useCampaignPersistenceStore.getState().loadCampaign(guestCampaignId);
  }, [guestCampaignId, hostState]);
}
