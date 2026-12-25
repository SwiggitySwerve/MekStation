/**
 * Finishes the days and the journey the co-op host's clock already left
 * without their work (owedDayWork, owedJourney). A step - days that follow
 * each other, or a journey - is computed on the campaign as it is now,
 * installed without moving the date, and saved in one write that also clears
 * it from what is owed. That write is a version
 * compare-and-swap, so two windows cannot both land it.
 */

import type { DayReport } from '@/lib/campaign/dayReportTypes';

import { toast } from '@/components/shared/Toast';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { turnoverNeedsStarMap } from '@/lib/campaign/homeFaction';
import { owesDayWork } from '@/lib/campaign/owedDayWork';
import { moraleNeedsStarMap } from '@/lib/campaign/processors/contractMoraleProcessor';
import {
  refreshesContractMarket,
  refreshesUnitMarket,
} from '@/lib/campaign/processors/marketProcessors';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';
import { isStorageFull } from '@/stores/utils/clientSafeStorage';
import { ICampaign } from '@/types/campaign/Campaign';

import type {
  CampaignGet,
  CampaignSet,
  MaybePromise,
} from './useCampaignStore.types';

import {
  commitDay,
  installDays,
  type DayNotSavedReporter,
} from './campaignDayCommit';
import {
  computeDays,
  type ICampaignAdvance,
  type IComputedDay,
  type IDayRun,
} from './campaignDayCompute';
import { daysOfRun, startDayRun } from './campaignDayRun';
import { campaignDayStores } from './campaignDayStores';
import { journeyAdvance } from './campaignJourney';
import { MAKE_ROOM, whatIsKept } from './campaignStorageFull';
import { captureDayAdvanceSnapshot } from './dayAdvanceSnapshot';
import { isPromiseLike } from './maybePromise';
import { withStarMap } from './withStarMap';

/**
 * The host has the day, but its work was not saved here: the campaign shows
 * the host's record, which still owes the day.
 */
export const toastHostAdvancedNotSaved =
  (get: CampaignGet): DayNotSavedReporter =>
  (reason, restoreFailure) =>
    toast({
      message: restoreFailure
        ? `The day advance was not saved here (${reason}), and restoring the campaign failed (${restoreFailure}), but the host has advanced the day. Reload the campaign before you go on.`
        : isStorageFull(reason)
          ? `The host has advanced the day, but this browser's storage is full, so its costs, healing and repairs are still to be done here. ${whatIsKept(get())} ${MAKE_ROOM} Then advance the day again to finish it.`
          : `The day advance was not saved here (${reason}), but the host has advanced the day. Advance the day again to finish it.`,
      variant: 'error',
      // Stays until it is closed: it tells the player what to do.
      duration: isStorageFull(reason) ? 0 : 7000,
    });

/**
 * The advance the oldest owed day of `campaign` (on that day's date) belongs
 * to: its owed journey when that departed on this day, else this day and the
 * owed ones right after it, up to such a departure.
 */
function owedAdvance(
  get: CampaignGet,
  campaign: ICampaign,
  run: IDayRun,
): ICampaignAdvance {
  const journey = campaign.owedJourney;
  const departsOn = (day: Date): boolean =>
    !!journey && owesDayWork([journey.departs], day);
  if (!journey || !departsOn(campaign.currentDate)) {
    let days = 1;
    for (;;) {
      const next = addCampaignDays(campaign.currentDate, days);
      if (!owesDayWork(campaign.owedDayWork, next) || departsOn(next)) break;
      days += 1;
    }
    return daysOfRun(run, days);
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
 * Do the work `campaign` owes, oldest first, each step saved. It stops where
 * `run` says so and leaves the rest owed. Returns the last saved day's report,
 * null when none was saved, and undefined when nothing is owed.
 */
export function finishOwedDays(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  run: IDayRun = startDayRun(get),
): MaybePromise<DayReport | null> | undefined {
  const owed = campaign.owedDayWork;
  if (!owed?.length) return undefined;
  const needsMap =
    campaign.owedJourney ||
    turnoverNeedsStarMap(campaign) ||
    campaign.options.usePlanetaryCostReductions ||
    owed.some(
      (day) =>
        refreshesContractMarket(campaign, new Date(day)) ||
        moraleNeedsStarMap(campaign, new Date(day)) ||
        refreshesUnitMarket(campaign, new Date(day)),
    );
  if (needsMap && !isStarMapLoaded()) {
    return withStarMap(
      null,
      () => finishOwedDays(set, get, get().campaign ?? campaign, run) ?? null,
    );
  }
  let finished: DayReport | null = null;
  const after = (report: DayReport | null): MaybePromise<DayReport | null> => {
    let saved = report;
    while (saved) {
      finished = saved;
      const live = get().campaign;
      if (live?.id !== campaign.id || !live.owedDayWork?.length) break;
      if (!run.mayGoOn()) break;
      const next = finishOwedStep(set, get, live, run);
      if (isPromiseLike(next)) return next.then(after);
      saved = next;
    }
    if (finished)
      toastOwedDone(
        owed.length - (get().campaign?.owedDayWork?.length ?? 0),
        !!campaign.owedJourney,
      );
    return finished;
  };
  const first = finishOwedStep(set, get, campaign, run);
  return isPromiseLike(first) ? first.then(after) : after(first);
}

function toastOwedDone(days: number, isJourney: boolean): void {
  const done = isJourney
    ? 'The host had already made this jump, so only its remaining work was done: the travel fee, costs, healing and repairs.'
    : days === 1
      ? 'The host had already advanced this day, so only its remaining work was done: costs, healing and repairs.'
      : `The host had already advanced ${days} days, so only their remaining work was done: costs, healing and repairs.`;
  toast({ message: done, variant: 'info', duration: 7000 });
}

/** Do and save the oldest owed work that goes in one step. */
function finishOwedStep(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  run: IDayRun,
): MaybePromise<DayReport | null> {
  const [oldest] = campaign.owedDayWork ?? [];
  const start: ICampaign = { ...campaign, currentDate: new Date(oldest) };
  const advance = owedAdvance(get, start, run);
  const isJourney = advance.travelToSystemId !== undefined;
  const snapshot = captureDayAdvanceSnapshot(get, campaign);
  /** The last day, on the date the clock is at, with only the rest owed. */
  const settled = (days: readonly IComputedDay[]): IComputedDay => {
    const last = days[days.length - 1];
    const done = days.map((_, index) =>
      addCampaignDays(start.currentDate, index).toISOString(),
    );
    const rest = campaign.owedDayWork?.filter(
      (day) => !owesDayWork(done, new Date(day)),
    );
    return {
      ...last,
      campaign: {
        ...last.campaign,
        currentDate: campaign.currentDate,
        owedDayWork: rest?.length ? rest : undefined,
        owedJourney: isJourney ? undefined : campaign.owedJourney,
      },
    };
  };
  const report = commitDay(
    set,
    get,
    snapshot,
    () => {
      const days = computeDays(get, start, snapshot, advance);
      return installDays(
        set,
        get,
        [...days.slice(0, -1), settled(days)],
        snapshot,
        advance,
      );
    },
    toastHostAdvancedNotSaved(get),
  );
  if (!isJourney) return report;
  // A journey is saved whole and reported as one.
  const noted = (journey: DayReport | null): DayReport | null => {
    if (journey) run.saved([journey]);
    return journey;
  };
  return isPromiseLike(report) ? report.then(noted) : noted(report);
}
