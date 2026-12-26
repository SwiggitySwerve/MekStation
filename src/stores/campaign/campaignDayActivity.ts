/** The activity log entries a campaign day leaves. */

import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { DayReport } from '@/lib/campaign/dayReportTypes';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

import type { CampaignStore } from './useCampaignStore.types';

import {
  appendContractPaymentActivityEntries,
  contractPayoutEntryId,
} from './contractPaymentActivity';
import {
  appendDayEventActivityEntries,
  dayEventCauses,
} from './dayEventActivity';
import { useCampaignRosterStore } from './useCampaignRosterStore';

export function campaignDayFor(campaign: ICampaign): number {
  const startDate = campaign.campaignStartDate ?? campaign.currentDate;
  return campaignDaysBetween(startDate, campaign.currentDate);
}

export function emitDailyActivityEntries(
  write: CampaignStore['appendActivityLogEntry'],
  report: DayReport,
  postPipeline: { readonly dayNumber?: number },
  events: readonly IDayEvent[],
): void {
  const dayNumber = postPipeline.dayNumber ?? campaignDayFor(report.campaign);
  const dayId =
    postPipeline.dayNumber?.toString() ??
    report.date.toISOString().slice(0, 10);
  const campaignId = report.campaign.id;
  const append = (entry: IActivityLogEntry) =>
    write({
      ...entry,
      campaignId,
      campaignDate: report.date.toISOString().slice(0, 10),
    });
  const isoNow = new Date().toISOString();
  // The entry that ended each contract, if it was not by being fulfilled.
  const ended = new Map<unknown, string>();
  for (const heal of report.healedPersonnel) {
    append({
      id: `act-medical-${heal.personId}-${dayId}`,
      category: 'medical',
      timestamp: isoNow,
      campaignDay: dayNumber,
      message: `${heal.personName} recovered`,
      payload: {
        pilotId: heal.personId,
        pilotName: heal.personName,
        event: 'recovered',
      },
    });
  }
  for (const exp of report.expiredContracts) {
    const id = `act-finances-contract-expiry-${exp.contractId}-${dayId}`;
    ended.set(exp.contractId, id);
    append({
      id,
      category: 'finances',
      timestamp: isoNow,
      campaignDay: dayNumber,
      message: `Contract "${exp.contractName}" expired`,
      payload: {
        event: 'contract-expiry',
        amount: 0,
        currency: 'C-bills',
        memo: exp.contractName,
      },
    });
  }
  for (const { type, data } of events) {
    if (type !== 'contract_closed' && type !== 'contract_payment') continue;
    const contractId = String(data?.contractId);
    ended.set(contractId, contractPayoutEntryId(campaignId, contractId, dayId));
  }
  // Shares of a contract that ended with a battle applied before this day step.
  for (const { data } of events) {
    if (!data?.paymentId || !data.contractId || ended.has(data.contractId))
      continue;
    const contractId = String(data.contractId);
    const paidOn = report.date.toISOString().slice(0, 10);
    ended.set(
      contractId,
      contractPayoutEntryId(campaignId, contractId, paidOn),
    );
  }
  const causeOf = dayEventCauses(events, campaignId, dayId, ended);
  appendContractPaymentActivityEntries(append, report.campaign, events, {
    campaignDay: dayNumber,
    dayId,
    timestamp: isoNow,
    causeOf,
  });
  emitDailyCostEntry(append, report, dayNumber, dayId, isoNow);
  appendDayEventActivityEntries(
    append,
    events,
    { campaignId, campaignDay: dayNumber, dayId, timestamp: isoNow },
    useCampaignRosterStore.getState().units,
    causeOf,
  );
}

/** The entries of a battle applied outside a day step: review page or Retry. */
export function emitBattleActivityEntries(
  write: CampaignStore['appendActivityLogEntry'],
  campaign: ICampaign,
  events: readonly IDayEvent[],
): void {
  const entries: IActivityLogEntry[] = [];
  const append = (entry: IActivityLogEntry) =>
    entries.push({
      ...entry,
      campaignId: campaign.id,
      campaignDate: campaign.currentDate.toISOString().slice(0, 10),
    });
  const day = {
    campaignId: campaign.id,
    campaignDay: campaignDayFor(campaign),
    dayId: campaign.currentDate.toISOString().slice(0, 10),
    timestamp: new Date().toISOString(),
  };
  const causeOf = dayEventCauses(events, day.campaignId, day.dayId);
  appendContractPaymentActivityEntries(append, campaign, events, {
    ...day,
    causeOf,
  });
  appendDayEventActivityEntries(
    append,
    events,
    day,
    useCampaignRosterStore.getState().units,
    causeOf,
  );
  write(...entries);
}

/**
 * What the day's costs were for. Bills with a line of their own (overhead,
 * food, taxes, rent) are one amount here.
 */
function costParts({ costs }: DayReport): string {
  const parts = (
    [
      ['salaries', costs.salaries?.amount],
      ['maintenance', costs.maintenance?.amount],
      ['loans', costs.loanRepayment?.amount],
      [
        'other bills',
        costs.otherBills?.reduce((sum, { amount }) => sum + amount.amount, 0),
      ],
    ] as const
  ).flatMap(([what, amount]) =>
    amount ? [`${what} ${formatCBills(amount)}`] : [],
  );
  return parts.length ? ` (${parts.join(', ')})` : '';
}

function emitDailyCostEntry(
  append: (entry: IActivityLogEntry) => void,
  report: DayReport,
  dayNumber: number,
  dayId: string,
  timestamp: string,
): void {
  const totalAmount = report.costs.total?.amount ?? 0;
  if (totalAmount === 0) {
    return;
  }
  append({
    id: `act-finances-daily-costs-${dayId}`,
    category: 'finances',
    timestamp,
    campaignDay: dayNumber,
    message: `Daily costs: ${formatCBills(totalAmount)}${costParts(report)}`,
    payload: {
      event: 'daily-costs',
      amount: -totalAmount,
      currency: 'C-bills',
    },
  });
}
