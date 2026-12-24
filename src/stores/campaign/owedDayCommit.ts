/**
 * Finishes a day, or a whole journey, the co-op host's clock already left
 * without its work (owedDayWork, owedJourney): it is computed on the campaign
 * as it is now, installed without moving the date, and saved in one write
 * that also clears it from what is owed. That write is a version
 * compare-and-swap, so two windows cannot both land it.
 */

import type { DayReport } from '@/lib/campaign/dayAdvancement';

import { toast } from '@/components/shared/Toast';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { owesDayWork } from '@/lib/campaign/owedDayWork';
import {
  refreshesContractMarket,
  refreshesUnitMarket,
} from '@/lib/campaign/processors/marketProcessors';
import { originsNeedStarMap } from '@/lib/campaign/turnover/modifiers/originModifiers';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';
import { ICampaign } from '@/types/campaign/Campaign';

import type {
  CampaignGet,
  CampaignSet,
  MaybePromise,
} from './useCampaignStore.types';

import {
  commitDay,
  installDays,
  isPromiseLike,
  type DayNotSavedReporter,
} from './campaignDayCommit';
import {
  computeDays,
  ONE_DAY,
  type ICampaignAdvance,
} from './campaignDayCompute';
import { campaignDayStores } from './campaignDayStores';
import { journeyAdvance } from './campaignJourney';
import { captureDayAdvanceSnapshot } from './dayAdvanceSnapshot';
import { withStarMap } from './withStarMap';

/**
 * The host has the day, but its work was not saved here: the campaign shows
 * the host's record, which still owes the day.
 */
export const toastHostAdvancedNotSaved: DayNotSavedReporter = (
  reason,
  restoreFailure,
) =>
  toast({
    message: restoreFailure
      ? `The day advance was not saved here (${reason}), and restoring the campaign failed (${restoreFailure}), but the host has advanced the day. Reload the campaign before you go on.`
      : `The day advance was not saved here (${reason}), but the host has advanced the day. Advance the day again to finish it.`,
    variant: 'error',
    duration: 7000,
  });

/**
 * The advance the oldest owed day of `campaign` (on that day's date) belongs
 * to: its owed journey when that departed on this day, else the day alone.
 */
function owedAdvance(get: CampaignGet, campaign: ICampaign): ICampaignAdvance {
  const journey = campaign.owedJourney;
  if (!journey || !owesDayWork([journey.departs], campaign.currentDate)) {
    return ONE_DAY;
  }
  const preview = buildStarmapTravelPreview(
    campaign,
    journey.systemId,
    campaignDayStores,
  );
  // The host's clock moved by the days it was asked for, so the journey takes
  // those and arrives then, whatever a changed travel rule would plan now.
  return journeyAdvance(get, journey.systemId, {
    ...preview,
    elapsedDays: journey.days,
  });
}

/**
 * Do the oldest work `campaign` owes, one day or one whole journey, and save
 * it. Returns the last day's report once the save committed, null when it did
 * not, and undefined when nothing is owed.
 */
export function finishOwedDay(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
): MaybePromise<DayReport | null> | undefined {
  const [oldest] = campaign.owedDayWork ?? [];
  if (oldest === undefined) return undefined;
  const needsMap =
    campaign.owedJourney ||
    campaign.options.usePlanetaryCostReductions ||
    originsNeedStarMap(campaignDayStores.roster.getState().pilots) ||
    campaign.owedDayWork?.some(
      (day) =>
        refreshesContractMarket(campaign, new Date(day)) ||
        refreshesUnitMarket(campaign, new Date(day)),
    );
  if (needsMap && !isStarMapLoaded()) {
    return withStarMap(
      null,
      () => finishOwedDay(set, get, get().campaign ?? campaign) ?? null,
    );
  }
  const start: ICampaign = { ...campaign, currentDate: new Date(oldest) };
  const advance = owedAdvance(get, start);
  const isJourney = advance.travelToSystemId !== undefined;
  const finished = Array.from({ length: advance.days }, (_, index) =>
    addCampaignDays(start.currentDate, index).toISOString(),
  );
  const rest = campaign.owedDayWork?.filter(
    (day) => !owesDayWork(finished, new Date(day)),
  );
  const snapshot = captureDayAdvanceSnapshot(get, campaign);
  const report = commitDay(
    set,
    get,
    snapshot,
    () => {
      const days = computeDays(get, start, snapshot, advance);
      const last = days[days.length - 1];
      return installDays(
        set,
        get,
        [
          ...days.slice(0, -1),
          {
            ...last,
            campaign: {
              ...last.campaign,
              currentDate: campaign.currentDate,
              owedDayWork: rest?.length ? rest : undefined,
              owedJourney: isJourney ? undefined : campaign.owedJourney,
            },
          },
        ],
        snapshot,
        advance,
      );
    },
    toastHostAdvancedNotSaved,
  );
  const announce = (committed: DayReport | null): DayReport | null => {
    if (committed) {
      toast({
        message: isJourney
          ? 'The host had already made this jump, so only its remaining work was done: the travel fee, costs, healing and repairs.'
          : 'The host had already advanced this day, so only its remaining work was done: costs, healing and repairs.',
        variant: 'info',
        duration: 7000,
      });
    }
    return committed;
  };
  return isPromiseLike(report) ? report.then(announce) : announce(report);
}
