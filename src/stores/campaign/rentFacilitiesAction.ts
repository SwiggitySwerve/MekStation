/** Renting support facilities for a running contract, and repair bays. */
import type { IRentedFacilities } from '@/types/campaign/Mission';
import type { RepairBayKind } from '@/types/campaign/RentedBays';

import { rentFacilities } from '@/lib/campaign/facilities/rentals';
import { changeBays } from '@/lib/campaign/facilities/repairBays';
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
    return rentFacilities(
      campaign,
      mission && isContract(mission) ? mission : undefined,
      more,
    );
  });
}

/** Moves units into rented bays, or back to the usual site with `null`. */
export function rentRepairBays(
  wanted: Readonly<Record<string, RepairBayKind | null>>,
): ICommandActionResult {
  return applyHostChoice((campaign) => changeBays(campaign, wanted));
}
