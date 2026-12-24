/**
 * A co-op guest's market pages read the offers and the units from the host's
 * saved record. The live stream carries the balance and the ledger, not the
 * market, so each change on it re-reads the record.
 */
import { useEffect } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

/** Re-read a guest's campaign record whenever the host's state changes. */
export function useGuestMarketRefresh(campaign: ICampaign | null): void {
  const hostState = useCampaignMirrorStore((state) => state.campaign);
  const guestCampaignId =
    campaign?.coopSession?.mode === 'guest' ? campaign.id : undefined;

  useEffect(() => {
    if (!guestCampaignId || !hostState) return;
    void useCampaignPersistenceStore.getState().loadCampaign(guestCampaignId);
  }, [guestCampaignId, hostState]);
}
