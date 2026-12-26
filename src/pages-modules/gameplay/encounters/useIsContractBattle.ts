import { useStore } from 'zustand';

import { isBattleEncounter } from '@/lib/campaign/contracts/contractBattles';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

/**
 * Whether the encounter is a battle of a contract in the open campaign. The
 * contract sets its objective and rules, so nobody changes or deletes it here.
 */
export function useIsContractBattle(encounterId: string | null): boolean {
  return useStore(useCampaignStore(), ({ campaign }) =>
    encounterId && campaign
      ? Array.from(campaign.missions.values()).some((mission) =>
          isBattleEncounter(mission, encounterId),
        )
      : false,
  );
}
