import { useStore } from 'zustand';

import type { IEncounter } from '@/types/encounter';

import { isBattleEncounter } from '@/lib/campaign/contracts/contractBattles';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { EncounterStatus } from '@/types/encounter';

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

/**
 * Whether the battle has begun or is over, or is fought on the server. No page
 * sets it up any more then.
 */
export const hasBattleBegun = ({
  gameSessionId,
  status,
}: Pick<IEncounter, 'gameSessionId' | 'status'>): boolean =>
  isCoopMissionMatchId(gameSessionId) ||
  status === EncounterStatus.Launched ||
  status === EncounterStatus.Completed;
