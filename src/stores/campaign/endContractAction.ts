/** Ending a contract by choice, which breaks it. */
import { applyContractStanding } from '@/lib/campaign/factionStanding/contractStanding';
import { transitionMissionStatus } from '@/lib/campaign/missionStatusMachine';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums';
import { isContract } from '@/types/campaign/Mission';

import type { ICommandActionResult } from './campaignCommandActions';
import type { MaybePromise } from './useCampaignStore.types';

import { saveHostChoice } from './contractBattleActions';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Breaks a running contract. Monthly payments already received stay, nothing
 * more is paid, and the employer's regard falls as for any breach. The status
 * is final, so a second request is refused.
 */
export function endContract(
  contractId: string,
): MaybePromise<ICommandActionResult> {
  return saveHostChoice((campaign) => {
    const contract = campaign.missions.get(contractId);
    if (
      !contract ||
      !isContract(contract) ||
      isContractInert(contract) ||
      contract.status !== MissionStatus.ACTIVE
    )
      return 'This contract is not running.';
    if (
      getCampaignStore()
        .getState()
        .pendingBattleOutcomes.some((one) => one.contractId === contractId)
    )
      return 'A battle of this contract is waiting for its result. Apply it first.';
    const ended = transitionMissionStatus(
      contract,
      MissionStatus.BREACH,
      'ended-by-choice',
    ).mission;
    return {
      missions: new Map(campaign.missions).set(contractId, ended),
      factionStandings: applyContractStanding(
        campaign,
        ended,
        campaign.currentDate,
      ).factionStandings,
    };
  });
}
