/** A look ahead at coming days: what some day processors would do to a campaign. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { Money } from '@/types/campaign/Money';

import type { IDayEvent, IDayProcessor } from './dayPipeline';

import { nextCampaignDay } from './campaignCalendar';

/**
 * Runs `processors` over `days` campaign days; the projected campaign is never
 * stored. Only list processors that write nothing outside what they return.
 */
export function projectDays(
  campaign: ICampaign,
  days: number,
  processors: readonly IDayProcessor[],
  generatedAt: string,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IDayEvent[];
  /** The least cash at the start or the end of any of the days. */
  readonly lowestFunds: Money;
} {
  let current = campaign;
  let lowestFunds = campaign.finances.balance;
  const events: IDayEvent[] = [];

  for (let dayIndex = 0; dayIndex < days; dayIndex += 1) {
    const processedDate = current.currentDate;
    let working = current;
    for (const processor of processors) {
      const result = processor.process(working, processedDate);
      working = result.campaign;
      events.push(...result.events);
    }
    current = {
      ...working,
      currentDate: nextCampaignDay(processedDate),
      updatedAt: generatedAt,
    };
    const { balance } = current.finances;
    if (balance.amount < lowestFunds.amount) lowestFunds = balance;
  }

  return { campaign: current, events, lowestFunds };
}

/** Flat daily costs, and the bills financialProcessor posts one by one. */
export function sumDailyCosts(events: readonly IDayEvent[]): Money {
  return events.reduce((total, event) => {
    if (event.type === 'daily_costs') {
      return total.add(moneyFromUnknown(event.data?.total));
    }
    return event.type === 'transaction'
      ? total.add(moneyFromUnknown(event.data?.amount))
      : total;
  }, Money.ZERO);
}

function moneyFromUnknown(value: unknown): Money {
  if (value instanceof Money) return value;
  return typeof value === 'number' ? new Money(value) : Money.ZERO;
}
