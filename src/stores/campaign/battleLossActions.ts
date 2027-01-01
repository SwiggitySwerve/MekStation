/** The choice between the employer's money and the wreck, saved as one change. */
import type { BattleLossChoice } from '@/types/campaign/BattleLossOffer';

import {
  battleLossChoiceRefusal,
  keepBattleLossWreck,
  openBattleLossOffers,
  takeBattleLossMoney,
} from '@/lib/campaign/contracts/battleLossCompensation';
import { rosterWithoutUnit } from '@/lib/campaign/personnel/pilotSeats';
import { formatCBills } from '@/types/campaign/Money';

import {
  logUnitEvent,
  refuse,
  type UnitTradeResult,
} from './unitMarketActions';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Settle the open offer for one wreck. Its pilot stays without a unit. */
export async function chooseBattleLoss(
  unitId: string,
  choice: BattleLossChoice,
): Promise<UnitTradeResult> {
  const { campaign, dayAdvanceInFlight, commitRosterChange } =
    getCampaignStore().getState();
  if (!campaign) return refuse('No campaign loaded');
  const refusal = battleLossChoiceRefusal(campaign, dayAdvanceInFlight);
  if (refusal) return refuse(refusal);
  const offer = openBattleLossOffers(campaign).find(
    (one) => one.unitId === unitId,
  );
  if (!offer) return refuse('This offer is no longer open.');
  const takesMoney = choice === 'money';
  const result = await commitRosterChange(
    campaign,
    (roster) => (takesMoney ? rosterWithoutUnit(roster, unitId) : roster),
    takesMoney
      ? takeBattleLossMoney(campaign, offer)
      : keepBattleLossWreck(campaign, offer),
  );
  if (!result.committed)
    return refuse(result.reason ?? 'The campaign could not be saved.');
  const money = formatCBills(offer.amount);
  logUnitEvent(
    campaign,
    takesMoney ? 'wreck-paid' : 'wreck-kept',
    `${offer.matchId}-${unitId}`,
    takesMoney
      ? `Received ${money} for the wreck of ${offer.unitName}`
      : `Kept the wreck of ${offer.unitName} instead of ${money}`,
  );
  return { applied: true };
}
