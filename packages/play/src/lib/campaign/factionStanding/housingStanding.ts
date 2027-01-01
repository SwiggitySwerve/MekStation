/**
 * What standing does to the cost of housing on a planet (which regard counts:
 * MekHQ e7adc2c6f Accountant.java:195-209 and 627-655).
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { isInTransit } from '@/lib/campaign/isInTransit';
import { isStarMapLoaded, starMap } from '@/lib/starmap/starMap';
import { holderRegards } from '@/lib/starmap/systemAccess';
import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import {
  paysForFood,
  paysForHousing,
} from '@/types/campaign/options/foodAndHousing';

import { getBarracksCostMultiplier } from './standingEffects';

/**
 * Whether the company has a food and housing bill, which comes with pay by
 * role, and what it costs depends on where the company is.
 */
export function standingChangesHousingCost({
  options,
}: Pick<ICampaign, 'options'>): boolean {
  return (
    !!options.standingChangesHousing &&
    !!options.trackFactionStanding &&
    options.useRoleBasedSalaries &&
    (paysForFood(options) || paysForHousing(options))
  );
}

/**
 * The multiplier on the cost of housing on `date`. The best regard
 * counts among the employers of active contracts in the current system, and
 * without one among the system's holders. It starts at 0, as MekHQ's does, so
 * a bad standing never raises the bill. It is 1 with the option off, during a
 * journey, and while the star map is not loaded (loadStarMap).
 */
export function housingStandingMultiplier(
  campaign: ICampaign,
  date: Date = campaign.currentDate,
): number {
  const { arrivesOn } = campaign;
  if (!standingChangesHousingCost(campaign) || !isStarMapLoaded()) return 1;
  if (isInTransit(arrivesOn, date)) return 1;
  const map = starMap();
  const system = map.findSystem(campaign.currentSystemId ?? 'terra', date);
  if (!system) return 1;
  const employers = selectActiveContracts(campaign)
    .filter(({ systemId }) => map.resolveId(systemId) === system.id)
    .map(
      ({ employerId }) => campaign.factionStandings?.[employerId]?.regard ?? 0,
    );
  const regards = employers.length
    ? employers
    : holderRegards(campaign, system);
  return getBarracksCostMultiplier(getStandingLevel(Math.max(0, ...regards)));
}
