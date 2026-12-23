/**
 * Finishes a day the co-op host's clock already left without its work
 * (owedDayWork): the day is computed on the campaign as it is now, installed
 * without moving the date, and saved in one write that also clears it from
 * the list. That write is a version compare-and-swap, so two windows cannot
 * both land it.
 */

import type { DayReport } from '@/lib/campaign/dayAdvancement';

import { toast } from '@/components/shared/Toast';
import { ICampaign } from '@/types/campaign/Campaign';

import type { MaybePromise } from './useCampaignStore.types';

import {
  commitDay,
  computeDay,
  installDay,
  isPromiseLike,
  type CampaignGet,
  type CampaignSet,
  type DayNotSavedReporter,
} from './campaignDayCommit';
import { captureDayAdvanceSnapshot } from './dayAdvanceSnapshot';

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
 * Do the work of the oldest day `campaign` owes and save it. Returns that
 * day's report once the save committed, null when it did not, and undefined
 * when no day is owed.
 */
export function finishOwedDay(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
): MaybePromise<DayReport | null> | undefined {
  const [day, ...rest] = campaign.owedDayWork ?? [];
  if (day === undefined) return undefined;
  const snapshot = captureDayAdvanceSnapshot(get, campaign);
  const report = commitDay(
    set,
    get,
    snapshot,
    () => {
      const computed = computeDay(
        get,
        { ...campaign, currentDate: new Date(day) },
        snapshot,
      );
      const finished: ICampaign = {
        ...computed.campaign,
        currentDate: campaign.currentDate,
        owedDayWork: rest.length > 0 ? rest : undefined,
      };
      return installDay(
        set,
        get,
        { ...computed, campaign: finished },
        snapshot,
      );
    },
    toastHostAdvancedNotSaved,
  );
  const announce = (committed: DayReport | null): DayReport | null => {
    if (committed) {
      toast({
        message:
          'The host had already advanced this day, so only its remaining work was done: costs, healing and repairs.',
        variant: 'info',
        duration: 7000,
      });
    }
    return committed;
  };
  return isPromiseLike(report) ? report.then(announce) : announce(report);
}
