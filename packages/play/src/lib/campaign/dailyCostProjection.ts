/** What the campaign's running costs come to, before they are charged. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { selectActiveLoanDailyRepayment } from '@/lib/campaign/campaignCommandSelectors';
import { DEFAULT_DAILY_SALARY } from '@/lib/campaign/dayReportTypes';
import { planetaryCostShare } from '@/lib/campaign/planetaryCostReductions';
import { maintenanceToday } from '@/lib/finances/FinanceService';
import {
  monthlyPeacetimeCosts,
  type IPeacetimeCosts,
} from '@/lib/finances/peacetimeCost';
import { getAllUnits } from '@/types/campaign/Force';

/**
 * A daily-cost projection — the recurring C-bill drain the player faces
 * each day. Mirrors `processDailyCosts`: salary per billable pilot,
 * maintenance per unit, plus the summed daily repayment of active loans
 * (loan repayment flows through the daily-cost pipeline).
 */
export interface IDailyCostProjection {
  /** Daily salary cost in C-bills. */
  readonly salaries: number;
  /** Daily maintenance cost in C-bills. */
  readonly maintenance: number;
  /** Summed daily repayment of all active loans, in C-bills. */
  readonly loanRepayment: number;
  /** Total daily cost in C-bills. */
  readonly total: number;
  /**
   * A month of peacetime running costs, charged on the first and not part of
   * `total`; absent while that option is off.
   */
  readonly peacetime?: IPeacetimeCosts;
}

/**
 * Project the daily-cost figure for the Finances page. `pilotCount` is
 * passed in because billable-personnel state lives on
 * `useCampaignRosterStore` (not the campaign aggregate) — the page
 * resolves them and hands them here so this stays a pure function.
 *
 * @param campaign - the live campaign
 * @param pilotCount - billable pilot count (roster store)
 */
export function selectDailyCostProjection(
  campaign: ICampaign | null,
  pilotCount: number,
): IDailyCostProjection {
  if (!campaign) {
    return { salaries: 0, maintenance: 0, loanRepayment: 0, total: 0 };
  }

  const options = campaign.options;

  const salaries = options.payForSalaries
    ? Math.round(DEFAULT_DAILY_SALARY * options.salaryMultiplier * pilotCount)
    : 0;

  const rootForce = campaign.forces.get(campaign.rootForceId);
  const maintenance = Math.round(
    maintenanceToday(campaign).costOf(
      rootForce ? getAllUnits(rootForce, campaign.forces) : [],
      planetaryCostShare(campaign, 'maintenance'),
    ),
  );

  const loanRepayment = selectActiveLoanDailyRepayment(campaign);

  return {
    salaries,
    maintenance,
    loanRepayment,
    total: salaries + maintenance + loanRepayment,
    ...(options.peacetimeCosts === true && {
      peacetime: monthlyPeacetimeCosts(campaign),
    }),
  };
}
