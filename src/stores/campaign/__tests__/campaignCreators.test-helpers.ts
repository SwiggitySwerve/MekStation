/** The three ways to create campaign Bravo over a loaded campaign. */
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { useCampaignStore } from '../useCampaignStore';

export const campaignCreators = [
  [
    'solo',
    () => useCampaignStore().getState().createCampaign('Bravo', 'mercenary'),
  ],
  [
    'co-op host',
    () =>
      useCampaignStore()
        .getState()
        .createCampaign('Bravo', 'mercenary', undefined, {
          coopSession: createHostCoopSession('ROOMBB', 'match-b'),
        }),
  ],
  [
    'guest mirror',
    () =>
      useCampaignStore().getState().createGuestMirrorCampaign('match-b', {
        campaignId: 'host-campaign-b',
        campaignName: 'Bravo',
        factionId: 'mercenary',
        roomCode: 'ROOMBB',
      }),
  ],
] as const;
