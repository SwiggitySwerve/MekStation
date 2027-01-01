/**
 * A co-op guest's campaign pages read what the live stream does not carry from
 * the host's saved record: offers, units, repairs, salvage, parts and the GM's
 * corrections to them. Each change on the stream re-reads the record.
 */
import { useEffect } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { followCampaignSyncSeat } from '@/lib/campaign/coop/campaignSyncTransportSeat';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { readGuestCampaignAgain } from '@/stores/campaign/coopCampaignProjection';
import {
  bindGuestCampaignViews,
  guestViewReadsRecord,
} from '@/stores/campaign/guestCampaignView';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/** Re-read a guest's campaign record whenever the host's state changes. */
export function useGuestRecordRefresh(campaign: ICampaign | null): void {
  const hostState = useCampaignMirrorStore((state) => state.campaign);
  const guestCampaignId =
    campaign?.coopSession?.mode === 'guest' ? campaign.id : undefined;

  const matchId = getCoopMatchId(campaign?.coopSession);
  const playerId =
    matchId && guestCampaignId
      ? readCoopCampaignToken(matchId)?.playerId
      : undefined;

  // Some record pages have no co-op panel. They still share the guest's
  // existing seat, including a replacement connection after a drop.
  useEffect(() => {
    if (!guestCampaignId || !matchId || !playerId) return;
    return followCampaignSyncSeat(
      { campaignId: guestCampaignId, matchId, playerId, role: 'guest' },
      (transport) => bindGuestCampaignViews(transport, true),
    );
  }, [guestCampaignId, matchId, playerId]);

  useEffect(() => {
    if (
      !guestCampaignId ||
      hostState?.campaignId !== guestCampaignId ||
      guestViewReadsRecord(hostState)
    )
      return;
    void readGuestCampaignAgain(guestCampaignId);
  }, [guestCampaignId, hostState]);
}
