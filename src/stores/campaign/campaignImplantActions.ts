/** Buying an implant for one person with the campaign's money. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { orderPriceRefusal } from '@/lib/campaign/repair/orderPayment';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { getSPADefinition, hasSPA } from '@/lib/spa';
import { IMPLANT_PRICES, isSoldImplant } from '@/lib/spa/catalog/implantPrices';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type { ICommandActionResult } from './campaignCommandActions';

import { changePerson } from './campaignPersonnelActions';
import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Why no implant at all can be bought for this person, if none can. */
export function implantBuyerRefusal(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null | undefined,
): string | undefined {
  if (!pilot) return `${entry.pilotName} has no pilot record.`;
  return isRosterPilotDeployable(entry)
    ? undefined
    : `${entry.pilotName} is not on active duty.`;
}

/** Bought here, or already one of the pilot's abilities. */
export function hasImplant(
  entry: ICampaignRosterEntry,
  pilot: IPilot,
  implantId: string,
): boolean {
  return hasSPA(
    [
      ...(entry.implants ?? []),
      ...pilot.abilities.map(({ abilityId }) => abilityId),
    ],
    implantId,
  );
}

/** Take the price from the campaign and give the person the implant. */
export function buyImplant(
  pilotId: string,
  implantId: string,
): ICommandActionResult {
  if (!isSoldImplant(implantId))
    return { applied: false, reason: 'That implant is not for sale.' };
  const price = IMPLANT_PRICES[implantId];
  const result = changePerson(pilotId, (entry, { campaign, pilots }) => {
    const pilot = pilots.get(pilotId);
    const refusal = implantBuyerRefusal(entry, pilot);
    if (refusal || !pilot) return refusal ?? 'No pilot record.';
    if (hasImplant(entry, pilot, implantId))
      return `${entry.pilotName} already has this implant.`;
    const funds = orderPriceRefusal(campaign, price);
    if (funds) return funds;
    getCampaignStore()
      .getState()
      .updateCampaign({
        finances: {
          ...campaign.finances,
          ...recordTransaction(campaign.finances, {
            id: `tx-implant-${pilotId}-${implantId}`,
            type: TransactionType.Expense,
            amount: new Money(price),
            date: campaign.currentDate,
            description: `${getSPADefinition(implantId)?.displayName} for ${entry.pilotName}`,
          }),
        },
      });
    return { implants: [...(entry.implants ?? []), implantId] };
  });
  if (result.applied) void saveThenSync();
  return result;
}

/**
 * The pilot record gets the implant once the payment is saved. After a save
 * that failed, the sync of any later saved day sends it.
 */
async function saveThenSync(): Promise<void> {
  const saved = await getCampaignStore().getState().saveCampaign();
  if (saved.committed) await syncCampaignPilotRecords();
}
