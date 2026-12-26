/**
 * A run of ordinary days (Advance Week, Advance Month, days a co-op host still
 * owes), saved in as few steps as give the same campaign as day by day.
 */

import type { DayReport } from '@/lib/campaign/dayReportTypes';

import { toast } from '@/components/shared/Toast';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  battlesLostUnseen,
  openBattleIds,
  opensMatter,
} from '@/lib/campaign/dayWarnings';
import { dueUnitDeliveries } from '@/lib/campaign/markets/unitDelivery';
import { rosterAfterRefits } from '@/lib/campaign/refit/refitDesign';

import type { ICampaignAdvance, IDayRun } from './campaignDayCompute';
import type { CampaignGet, CampaignStore } from './useCampaignStore.types';

import { errorMessage, toastNotSaved } from './campaignDayCommit';
import { ONE_DAY } from './campaignDayCompute';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/** At most `days` ordinary days of `run` in one step. */
export const daysOfRun = (run: IDayRun, days: number): ICampaignAdvance => ({
  ...ONE_DAY,
  days,
  run,
});

/**
 * A run that starts from the campaign as it is now. It ends rather than lose a
 * battle offered since: the player is told, and asked again on the next
 * advance, when the battle is no longer new.
 */
export function startDayRun(get: CampaignGet): IDayRun {
  const { campaign: before, pendingBattleOutcomes: queued } = get();
  const askedAbout = before ? openBattleIds(before, queued) : new Set<string>();
  const lostNext = ({
    campaign,
    pendingBattleOutcomes,
  }: Pick<CampaignStore, 'campaign' | 'pendingBattleOutcomes'>) =>
    campaign
      ? battlesLostUnseen(campaign, pendingBattleOutcomes, askedAbout)
      : [];
  const reports: DayReport[] = [];
  let ended = false;
  const run: IDayRun = {
    reports,
    // A matter that waits for the player is saved with the day it opened on.
    // A bought unit joins, and a finished refit changes its unit, only when
    // the days are saved: the next day has to start from that.
    endsStep: (day, stepStart) =>
      lostNext(day).length > 0 ||
      opensMatter(stepStart, day.campaign) ||
      dueUnitDeliveries({ ...day.campaign, owedDayWork: undefined }).length >
        0 ||
      rosterAfterRefits(
        useCampaignRosterStore.getState().units,
        stepStart.refitOrders,
        day.campaign.refitOrders,
      ) !== useCampaignRosterStore.getState().units,
    saved: (days) => {
      reports.push(...days);
    },
    mayGoOn: () => {
      if (ended) return false;
      if (run.failure !== undefined) {
        toastNotSaved(get, ONE_DAY.name, errorMessage(run.failure), null);
        ended = true;
        return false;
      }
      const { campaign } = get();
      const lost = lostNext(get());
      if (!campaign || lost.length === 0) return true;
      toast({
        message: `Stopped on ${formatCampaignDate(campaign.currentDate)}. ${lost.map(({ text }) => text).join(' ')}`,
        variant: 'warning',
        // Stays until it is closed: the player may have looked away.
        duration: 0,
      });
      ended = true;
      return false;
    },
  };
  return run;
}
