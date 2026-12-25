import { useEffect } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { MissionHostChoices } from '@/types/multiplayer/Protocol';

import { readGuestCampaignAgain } from '@/stores/campaign/coopCampaignProjection';

/**
 * Reads the campaign again for a guest when the host's page knows of other
 * reinforcement rolls than this one: the live stream does not carry them. A read
 * that failed is tried again when the host's page next says so.
 */
export function useHostRolls(
  campaign: ICampaign | null,
  battle: IContractBattle | undefined,
  told: MissionHostChoices['later'],
): void {
  const guestCampaignId =
    campaign?.coopSession?.mode === 'guest' ? campaign.id : undefined;
  const known =
    battle?.id === told?.battleId
      ? Object.keys(battle?.reinforcements ?? {}).length
      : -1;
  const differs = told !== undefined && told.rolled !== known;
  useEffect(() => {
    if (guestCampaignId && differs)
      void readGuestCampaignAgain(guestCampaignId);
  }, [differs, guestCampaignId, told]);
}
