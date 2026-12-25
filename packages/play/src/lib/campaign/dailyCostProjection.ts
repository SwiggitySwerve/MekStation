/** What the campaign's running costs come to, before they are charged. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  selectActiveLoanDailyRepayment,
  selectBillablePilotCount,
} from '@/lib/campaign/campaignCommandSelectors';
import { isFirstOfMonth, isMonday } from '@/lib/campaign/dayPipeline';
import { DEFAULT_DAILY_SALARY } from '@/lib/campaign/dayReportTypes';
import { monthlyRent } from '@/lib/campaign/facilities/rentals';
import { standingBays, weeklyBill } from '@/lib/campaign/facilities/repairBays';
import { standingChangesHousingCost } from '@/lib/campaign/factionStanding/housingStanding';
import { monthlyBills } from '@/lib/campaign/monthlyBills';
import { planetaryCostShare } from '@/lib/campaign/planetaryCostReductions';
import { maintenanceToday } from '@/lib/finances/FinanceService';
import { monthlyPeacetimeCosts } from '@/lib/finances/peacetimeCost';
import { getAllUnits } from '@/types/campaign/Force';
import { titleWords } from '@/utils/formatting/titleWords';

/** Beyond this many days the runway is reckoned from the average day. */
const RUNWAY_COUNTED_DAYS = 3650;

/** One named cost, in whole C-bills. */
export interface INamedCost {
  readonly id: string;
  readonly label: string;
  readonly amount: number;
}

/** A cost that is charged in one go on its day. */
export interface IBill extends INamedCost {
  readonly due: 'month' | 'week';
}

export interface IDailyCostProjection {
  /**
   * What an average day costs: what is charged every day, and the day's
   * share of each bill. Taxes are not in it, and a cost of nothing is left out.
   */
  readonly perDay: readonly INamedCost[];
  /** The sum of `perDay`. */
  readonly total: number;
  /** What the next first of a month and the next Monday charge. */
  readonly bills: readonly IBill[];
  /** Units whose peacetime running costs are not known and not counted. */
  readonly unknownRunningCosts: number;
  /**
   * Days the balance pays for at these costs, with each bill on its day;
   * Infinity when nothing costs anything.
   */
  readonly runwayDays: number;
}

const sumOf = (costs: readonly INamedCost[]): number =>
  costs.reduce((sum, { amount }) => sum + amount, 0);

/** The day the next bills of the month are charged: today, on a first. */
function nextBillDay(today: Date): Date {
  if (isFirstOfMonth(today)) return today;
  const next = new Date(today);
  next.setUTCMonth(today.getUTCMonth() + 1, 1);
  return next;
}

const DAYS_BETWEEN = { month: 30, week: 7 } as const;

/** What falls due on `day` besides the costs of every day. */
const billsOn = (bills: readonly IBill[], day: Date): number =>
  sumOf(
    bills.filter(({ due }) =>
      due === 'month' ? isFirstOfMonth(day) : isMonday(day),
    ),
  );

function countRunway(
  balance: number,
  daily: number,
  bills: readonly IBill[],
  today: Date,
): number {
  const average =
    daily +
    bills.reduce((sum, { amount, due }) => sum + amount / DAYS_BETWEEN[due], 0);
  if (average <= 0) return Number.POSITIVE_INFINITY;
  const roughly = Math.max(0, Math.floor(balance / average));
  if (roughly > RUNWAY_COUNTED_DAYS) return roughly;
  const day = new Date(today);
  let left = balance;
  let days = 0;
  while (days <= RUNWAY_COUNTED_DAYS) {
    left -= daily + billsOn(bills, day);
    if (left < 0) break;
    day.setUTCDate(day.getUTCDate() + 1);
    days += 1;
  }
  return days;
}

/** Whether these costs depend on where the company is. */
export function costsNeedStarMap(campaign: ICampaign | null): boolean {
  return (
    !!campaign &&
    (!!campaign.options.usePlanetaryCostReductions ||
      standingChangesHousingCost(campaign))
  );
}

/** What the next first of a month and the next Monday charge. */
function dueBills(
  campaign: ICampaign,
  entries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
  peacetime: number,
): readonly IBill[] {
  const byRole = campaign.options.useRoleBasedSalaries
    ? monthlyBills(campaign, nextBillDay(campaign.currentDate), entries, pilots)
    : undefined;
  const monthly = [
    ['salaries', 'Salaries', byRole?.salaries.amount],
    ['overhead', 'Overhead', byRole?.overhead.amount],
    [
      'food-and-housing',
      byRole?.foodAndHousingName.replace(/food|housing/g, titleWords),
      byRole?.foodAndHousing.amount,
    ],
    ['peacetime', 'Peacetime Running Costs', peacetime],
    ['facilities', 'Rented Facilities', monthlyRent(campaign)],
  ] as const;
  const bays = Object.values(standingBays(campaign)).map(({ kind }) => kind);
  return [
    ...monthly.map(([id, label = '', amount = 0]) => ({
      id,
      label,
      amount: Math.round(amount),
      due: 'month' as const,
    })),
    {
      id: 'repair-bays',
      label: 'Rented Repair Bays',
      amount: weeklyBill(campaign, bays),
      due: 'week' as const,
    },
  ].filter(({ amount }) => amount > 0);
}

/**
 * Projects the running costs of the company as the day advance will charge
 * them (processors/dailyCostsProcessor.ts and financialProcessor.ts).
 * `pilots` are the vault's, whose experience sets the pay by role.
 */
export function selectDailyCostProjection(
  campaign: ICampaign,
  entries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): IDailyCostProjection {
  const { options } = campaign;
  const peacetime =
    options.peacetimeCosts === true ? monthlyPeacetimeCosts(campaign) : null;
  const bills = dueBills(campaign, entries, pilots, peacetime?.total ?? 0);

  const rootForce = campaign.forces.get(campaign.rootForceId);
  const maintenance = Math.round(
    maintenanceToday(campaign).costOf(
      rootForce ? getAllUnits(rootForce, campaign.forces) : [],
      planetaryCostShare(campaign, 'maintenance'),
    ),
  );
  const daily: INamedCost[] = [
    { id: 'maintenance', label: 'Maintenance', amount: maintenance },
    {
      id: 'loan-repayment',
      label: 'Loan Repayment',
      amount: selectActiveLoanDailyRepayment(campaign),
    },
  ];
  if (!options.useRoleBasedSalaries && options.payForSalaries)
    daily.unshift({
      id: 'salaries',
      label: 'Salaries',
      amount: Math.round(
        DEFAULT_DAILY_SALARY *
          options.salaryMultiplier *
          selectBillablePilotCount(entries),
      ),
    });
  const perDay = [
    ...bills.map(({ id, label, amount, due }) => ({
      id,
      label,
      amount: Math.round(amount / DAYS_BETWEEN[due]),
    })),
    ...daily,
  ].filter(({ amount }) => amount !== 0);

  return {
    perDay,
    total: sumOf(perDay),
    bills,
    unknownRunningCosts: peacetime?.unknown ?? 0,
    runwayDays: countRunway(
      campaign.finances.balance.amount,
      sumOf(daily),
      bills,
      campaign.currentDate,
    ),
  };
}
