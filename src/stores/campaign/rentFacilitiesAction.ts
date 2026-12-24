/** Renting support facilities for a running contract. */
import type { IRentedFacilities } from '@/types/campaign/Mission';

import { rentFacilities } from '@/lib/campaign/facilities/rentals';
import { isContract } from '@/types/campaign/Mission';

import type { ICommandActionResult } from './campaignCommandActions';

import { applyHostChoice } from './contractBattleActions';

/** Rents `more` facilities until the contract ends. */
export function rentForContract(
  contractId: string,
  more: Partial<IRentedFacilities>,
): ICommandActionResult {
  return applyHostChoice((campaign) => {
    const mission = campaign.missions.get(contractId);
    const next = rentFacilities(
      campaign,
      mission && isContract(mission) ? mission : undefined,
      more,
    );
    return typeof next === 'string'
      ? next
      : { missions: new Map(campaign.missions).set(contractId, next) };
  });
}
