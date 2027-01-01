import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { isTradeOffered } from '@/lib/campaign/markets/personnelMarket';
import { hasCrewTrade, tradeList } from '@/lib/campaign/personnel/crewTrade';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { seatTrade } from '@/lib/campaign/personnel/vehicleCrew';

/**
 * Whether somebody on the roster can take this unit, by the rules
 * `assignCampaignPilot` refuses a person with: fit for duty and of its trade. A
 * trade that nobody applies with is learned on the Personnel page, so there
 * anybody fit of a combat trade counts.
 */
export function rosterCanCrew(
  unit: IRosterUnitProjection,
  campaign: Pick<ICampaign, 'campaignType' | 'unitMaxStates'>,
  pilots: readonly ICampaignRosterEntry[],
): boolean {
  const trade = seatTrade(unit, campaign.unitMaxStates?.[unit.unitId], pilots);
  const offered =
    trade && tradeList(trade).some((role) => isTradeOffered(campaign, role));
  return pilots.some(
    (pilot) =>
      isRosterPilotDeployable(pilot) &&
      hasCrewTrade(pilot, offered ? trade : undefined),
  );
}
