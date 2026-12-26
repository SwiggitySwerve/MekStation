/**
 * Day Advancement - Processes daily campaign progression
 *
 * Handles the passage of one day in the campaign:
 * - Personnel healing (reduce injury days, clear healed injuries)
 * - Contract expiration (check end dates, update statuses)
 * - Daily costs (salaries per person, maintenance per unit)
 *
 * Returns a DayReport summarizing all events that occurred.
 *
 * Based on MekHQ's daily advancement loop, simplified for MVP.
 *
 * # Module layout (decompose refactor)
 *
 * The individual phase implementations live in co-located sibling modules:
 *
 *   - `dayReportTypes.ts`       — report/event interfaces + cost constants
 *   - `healingProcessing.ts`    — `processHealing` (personnel phase)
 *   - `contractProcessing.ts`   — `processContracts` (missions phase)
 *   - `dailyCostsProcessing.ts` — `processDailyCosts` (finance phase)
 *
 * @module lib/campaign/dayAdvancement
 *
 * # Pipeline Order
 *
 * A campaign day runs through the `DayPipelineRegistry`
 * (`useCampaignStore.advanceDay` uses `advanceDayViaPipeline`). The canonical
 * order — sorted by each processor's `phase` value — is:
 *
 *   1. healingProcessor            (PERSONNEL = 100)
 *   2. postBattleProcessor         (MISSIONS - 50 = 350)
 *   3. salvageProcessor            (MISSIONS - 25 = 375)
 *   4. repairQueueBuilderProcessor (MISSIONS - 10 = 390)
 *   5. contractProcessor           (MISSIONS = 400)
 *   6. dailyCostsProcessor         (FINANCES = 700)
 *   7. randomEventsProcessor / market processors (EVENTS = 800)
 *
 * The post-battle → salvage → repair → contract chain (#2–#5) is an
 * invariant: each step consumes the previous step's output, and
 * contract closure logic depends on all three battle-effects processors
 * having completed.
 *
 * # Dependency Map — Processor cross-read audit
 *
 * Each processor in the `DayPipelineRegistry` pipeline receives the
 * previous processor's output `ICampaign` as its input. The READ side of
 * `campaign.personnel` within each processor operates on the snapshot
 * handed in — no processor reads state that a *prior* processor wrote
 * into `campaign.personnel` for that processor's own read-phase logic.
 * Concretely:
 *
 *   healingProcessor (phase 100)
 *     READ : iterates `campaign.personnel` for wounded entries.
 *     WRITE: returns spread with updated `personnel` map.
 *     DEPENDENCY ON PRIOR: none — first personnel-phase processor.
 *
 *   postBattleProcessor (phase 350)
 *     READ : `campaign.personnel` for pilot XP + wound updates.
 *     WRITE: returns spread with updated `personnel` map.
 *     DEPENDENCY ON PRIOR: reads `campaign.pendingBattleOutcomes` (not
 *       from personnel writes). Healing results in `campaign.personnel`
 *       are incidentally present but the XP/wound logic is additive and
 *       does NOT branch on healing state. Safe to treat as independent.
 *
 *   vocationalTrainingProcessor (phase 800)
 *     READ : `campaign.personnel` for timer + eligibility.
 *     WRITE: returns spread with updated `personnel` map (timers + XP).
 *     DEPENDENCY ON PRIOR: none — eligibility is `ACTIVE` status only,
 *       which healing may have changed (WOUNDED → ACTIVE). This is
 *       intentional and desirable (newly-healed staff earn training).
 *       No dependency on what postBattle wrote.
 *
 *   autoAwardsProcessor (phase 100, same as healing but distinct ID)
 *     READ : `campaign.personnel` for award eligibility.
 *     WRITE: returns spread with updated `personnel` map (awards array).
 *     DEPENDENCY ON PRIOR: none — award checks look at kills/missions
 *       counters, not wound state or XP. Independent of healing.
 *
 *   turnoverProcessor (phase 100)
 *     READ : already reads from the roster + vault stores.
 *       No `campaign.personnel` read on the READ side.
 *     WRITE: returns spread with updated `personnel` map (departure status).
 *     DEPENDENCY ON PRIOR: none.
 *
 *   randomEventsProcessor (phase 800)
 *     READ : `campaign.personnel` for entry synthesis (life/prisoner events).
 *     WRITE: does NOT write `campaign.personnel` — returns unchanged campaign.
 *     DEPENDENCY ON PRIOR: none — read is additive event generation only.
 *
 * CONCLUSION: No processor N reads state written into `campaign.personnel`
 * by processor N-1 as a precondition for its own read-phase logic.
 * Each processor calls `stores.roster.getState().pilots` and
 * `buildPilotLookup(stores.vault.getState().pilots)` independently, which
 * is consistent with the `turnoverProcessor` pattern.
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
