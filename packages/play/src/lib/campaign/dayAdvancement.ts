/**
 * Turns a completed registry day into the campaign's `DayReport`. Phases are
 * registered in `processors/processorRegistration.ts` with `DayPhase` values;
 * the live store runs them. Based on MekHQ's daily advancement loop.
 *
 * The post-battle → salvage → repair queue → contract chain is an invariant:
 * each step consumes the previous step's output, and contract closure logic
 * depends on all three battle-effects processors having completed.
 *
 * Processors share the roster and vault stores within a day, so staff whom
 * healing returns to active can train the same day unless a later status
 * change or another eligibility check excludes them. A failed day is rolled
 * back by `campaignDayCompute`.
 *
 * @module lib/campaign/dayAdvancement
 */

import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { RandomEventCategory } from '@/types/campaign/events/randomEventTypes';
import { Money } from '@/types/campaign/Money';

import type {
  DailyCostBreakdown,
  DayReport,
  ExpiredContractEvent,
  HealedPersonEvent,
  TurnoverDepartureEvent,
} from './dayReportTypes';

import {
  type IDayPipelineCompleted,
  type IDayEvent,
  PERSONNEL_NEWS,
} from './dayPipeline';
import { asEventDataShape } from './utils/processorHelpers';

// Pipeline Integration

/** The events the day report tells in their own words. */
const NEWS_EVENTS: ReadonlySet<string> = new Set([
  'battle_loss_offer',
  'battle_loss_price_unknown',
  'contract_battle_missed',
  'contract_dates_moved',
  'contract_event',
  'contract_follow_up',
  'contract_installment',
  'contract_morale_changed',
  'contract_payment',
  'contract_payment_mismatch',
  'contract_reinforcements',
  'faction_accolade',
  'faction_censure',
  'faction_standing_changed',
  'prisoner_ransom_offer',
  'prisoners_taken',
  'refit-cancelled',
  'refit-completed',
  'refit-quality-lost',
  'scenario_generated',
  'unit_market_restock',
  'people_captured',
  'people_freed',
  'captive_ransom_offer',
  `random_event_${RandomEventCategory.PRISONER}`,
  `random_event_${RandomEventCategory.LIFE}`,
  `random_event_${RandomEventCategory.HISTORICAL}`,
]);

/**
 * The day's costs with the bills the finance steps tell one by one
 * (`transaction` events): role-based pay and its maintenance, overhead, food,
 * taxes, rent and peacetime costs. A bill that could not be paid has no amount.
 */
function withBills(
  costs: DailyCostBreakdown,
  events: readonly IDayEvent[],
): DailyCostBreakdown {
  let { salaries, maintenance, loanRepayment, total } = costs;
  const otherBills: { type: TransactionType; amount: Money }[] = [];
  for (const { type: event, data } of events) {
    if (event !== 'transaction') continue;
    const { transactionType: type, amount: paid } = asEventDataShape<{
      readonly transactionType: TransactionType;
      readonly amount?: number;
    }>(data);
    if (!paid) continue;
    const amount = new Money(paid);
    total = total.add(amount);
    if (type === TransactionType.Salary) salaries = salaries.add(amount);
    else if (type === TransactionType.Maintenance)
      maintenance = maintenance.add(amount);
    else if (type === TransactionType.LoanPayment)
      loanRepayment = loanRepayment.add(amount);
    else otherBills.push({ type, amount });
  }
  return { ...costs, salaries, maintenance, loanRepayment, total, otherBills };
}

/**
 * Convert a completed registry day into the legacy `DayReport`
 * shape consumed by the campaign store and UI panels. Filters the typed
 * event stream into the per-category arrays the report exposes. A failed
 * day has no report; callers check `result.failure` first.
 *
 * @param result - A completed day from `DayPipelineRegistry`
 * @returns The day as a `DayReport`
 */
export function convertToLegacyDayReport(
  result: IDayPipelineCompleted,
): DayReport {
  const healedPersonnel: HealedPersonEvent[] = result.events
    .filter((e: IDayEvent) => e.type === 'healing')
    .map((e: IDayEvent) => asEventDataShape<HealedPersonEvent>(e.data));

  const expiredContracts: ExpiredContractEvent[] = result.events
    .filter((e: IDayEvent) => e.type === 'contract_expired')
    .map((e: IDayEvent) => asEventDataShape<ExpiredContractEvent>(e.data));

  const costEvent = result.events.find(
    (e: IDayEvent) => e.type === 'daily_costs',
  );
  const costs = withBills(
    costEvent?.data
      ? asEventDataShape<DailyCostBreakdown>(costEvent.data)
      : {
          salaries: Money.ZERO,
          maintenance: Money.ZERO,
          loanRepayment: Money.ZERO,
          total: Money.ZERO,
          personnelCount: 0,
          unitCount: 0,
        },
    result.events,
  );

  const turnoverDepartures: TurnoverDepartureEvent[] = result.events
    .filter((e: IDayEvent) => e.type === 'turnover_departure')
    .map((e: IDayEvent) => {
      const data = e.data as Record<string, unknown>;
      return {
        personId: data.personId as string,
        personName: data.personName as string,
        departureType: data.departureType as 'retired' | 'deserted',
        roll: data.roll as number,
        targetNumber: data.targetNumber as number,
        payoutAmount: data.payout as number,
        modifiers:
          (data.modifiers as TurnoverDepartureEvent['modifiers']) ?? [],
      };
    });

  const news = result.events
    .filter(({ type }) => NEWS_EVENTS.has(type))
    .map(({ description }) => description);

  return {
    ...(news.length ? { news } : {}),
    date: result.date,
    healedPersonnel,
    expiredContracts,
    costs,
    turnoverDepartures,
    personnelNews: result.events
      .filter(({ type }) => type === PERSONNEL_NEWS)
      .map(({ description }) => description),
    campaign: result.campaign,
  };
}
