import { toast } from '@/components/shared/Toast';
import { loadCompanyBattleValues } from '@/lib/campaign/contracts/companyScale';
import { contractStartsNeedStarMap } from '@/lib/campaign/contracts/contractArrival';
import { standingChangesHousingCost } from '@/lib/campaign/factionStanding/housingStanding';
import { turnoverNeedsStarMap } from '@/lib/campaign/homeFaction';
import { moraleNeedsStarMap } from '@/lib/campaign/processors/contractMoraleProcessor';
import {
  refreshesContractMarket,
  refreshesUnitMarket,
} from '@/lib/campaign/processors/marketProcessors';
import { mayOfferContractBattle } from '@/lib/campaign/scenario/scenarioConditions';
import { isStarMapLoaded, loadStarMap } from '@/lib/starmap/starMap';
import { ICampaign } from '@/types/campaign/Campaign';

import type { MaybePromise } from './useCampaignStore.types';

import { campaignDayStores } from './campaignDayStores';

/**
 * Whether the work of any of `days` needs the star map: finding parts by the
 * planet the company is on, a contract battle, for its gravity, a contract that
 * waits for the company, a housing bill
 * that standing changes, a refresh of either market, contract morale, and the
 * turnover of a force that names its House or Clan. A journey always does, and
 * its caller sees to that. So does work the planet affects, once a system is
 * recorded.
 */
export function daysNeedStarMap(
  campaign: ICampaign,
  days: readonly Date[],
): boolean {
  return (
    !!campaign.options.planetAffectsParts ||
    (!!campaign.options.planetAffectsRepairs && !!campaign.currentSystemId) ||
    (!!campaign.options.populationLimitsRecruits &&
      !!campaign.currentSystemId) ||
    !!campaign.options.usePlanetaryCostReductions ||
    standingChangesHousingCost(campaign) ||
    mayOfferContractBattle(campaign) ||
    contractStartsNeedStarMap(campaign) ||
    turnoverNeedsStarMap(campaign) ||
    days.some(
      (day) =>
        refreshesContractMarket(campaign, day) ||
        moraleNeedsStarMap(campaign, day) ||
        refreshesUnitMarket(campaign, day),
    )
  );
}

/**
 * Reads the Battle Values a refresh of the contract market on any of `days`
 * offers journey money by; null when nothing is to be read.
 */
export const loadBattleValuesForDays = (
  campaign: ICampaign,
  days: readonly Date[],
): Promise<void> | null =>
  days.some((day) => refreshesContractMarket(campaign, day))
    ? loadCompanyBattleValues(
        campaign,
        campaignDayStores.roster.getState().units,
      )
    : null;

/**
 * Runs `run` once the star map is there: at once when it is already loaded.
 * When it cannot be fetched the player is told and `failed` is the answer.
 */
export function withStarMap<T>(
  failed: T,
  run: () => MaybePromise<T>,
): MaybePromise<T> {
  if (isStarMapLoaded()) return run();
  return loadStarMap().then(run, () => {
    toast({
      message:
        'The star map could not be loaded, so nothing changed. Check the connection and try again.',
      variant: 'error',
    });
    return failed;
  });
}
