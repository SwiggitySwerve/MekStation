import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

/** The create request of a co-op session the GM hosts as a spectator. */
export function coopCreateBody(campaignId: string) {
  return {
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1',
    hostSeatKind: 'spectator',
    displayName: 'Host',
    coopCampaign: {
      campaignId,
      state: createEmptyCampaignState(campaignId),
      arbitrationMode: 'host-review',
    },
  };
}
