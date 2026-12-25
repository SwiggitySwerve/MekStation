/**
 * Daily Costs Processing - Finance phase of day advancement
 *
 * Also services campaign loans: each active loan's `dailyRepayment` is
 * summed into the daily cost and debited, the loan's `remainingBalance`
 * is decremented, and a loan settles to `repaid` once its balance hits
 * zero. A loan whose instalment the balance cannot cover is not paid.
 *
 * @module lib/campaign/dailyCostsProcessing
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { Transaction } from '@/types/campaign/Transaction';

import { isRosterPilotPaid } from '@/lib/campaign/personnel/statusRules';
import { planetaryCostShare } from '@/lib/campaign/planetaryCostReductions';
import {
  maintenanceToday,
  recordTransaction,
} from '@/lib/finances/FinanceService';
import { isSelfMaintained } from '@/lib/finances/maintenanceCost';
import { peacetimeCharges } from '@/lib/finances/peacetimeCost';
import {
  canPayInstalment,
  loanInstalment,
} from '@/types/campaign/CampaignLoan';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { getAllUnits } from '@/types/campaign/Force';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import {
  type DailyCostBreakdown,
  DEFAULT_DAILY_SALARY,
} from './dayReportTypes';

/**
 * Apply one day of repayment to the campaign's active loans.
 *
 * Each active loan repays `min(dailyRepayment, remainingBalance)` — the
 * final day repays only the residual so a loan never overpays. A loan
 * whose balance reaches zero settles to `repaid` and stops contributing
 * to the daily cost.
 *
 * An instalment that `funds` do not cover in full is not paid: the loan keeps
 * its balance, is overdue and is tried again the next day. There is no penalty
 * (MekHQ e7adc2c6f, `Finances.java:258-261,537-558`).
 *
 * @param loans - the campaign's loan ledger (may be empty/undefined)
 * @param funds - C-bills on hand
 * @returns the repaid C-bill total, the updated loan ledger and the loans missed
 */
function applyLoanRepayments(
  loans: readonly ICampaignLoan[] | undefined,
  funds: number,
): {
  repaid: number;
  nextLoans: readonly ICampaignLoan[];
  missed: readonly ICampaignLoan[];
} {
  if (!loans || loans.length === 0) {
    return { repaid: 0, nextLoans: loans ?? [], missed: [] };
  }

  let repaid = 0;
  const missed: ICampaignLoan[] = [];
  const nextLoans = loans.map((saved): ICampaignLoan => {
    if (saved.status !== 'active') return saved;
    const { overdue: _overdue, ...loan } = saved;

    // The last instalment repays only what is left, so a loan never overpays.
    const payment = loanInstalment(loan);
    if (!canPayInstalment(loan, funds - repaid)) {
      missed.push(loan);
      return { ...loan, overdue: true };
    }
    const isFinalInstalment = payment === loan.remainingBalance;
    repaid += payment;

    const remainingBalance = isFinalInstalment
      ? 0
      : loan.remainingBalance - payment;
    const status = isFinalInstalment ? 'repaid' : 'active';

    return {
      ...loan,
      remainingBalance,
      status,
    };
  });

  return { repaid, nextLoans, missed };
}

/**
 * Process daily costs for the campaign.
 *
 * Calculates:
 * - Flat salary, and maintenance, when role-based salaries are disabled
 * - Loan repayment: sum of every active loan's `dailyRepayment`
 *
 * Role-based salaries and their maintenance are charged by financialProcessor;
 * campaign loans are serviced here regardless of the salary mode.
 *
 * Deducts from campaign balance and records transactions.
 *
 * @param campaign - The campaign to process
 * @param rosterEntries - The roster as it stands now
 * @returns Updated finances, the updated loan ledger, and a cost breakdown
 */
export function processDailyCosts(
  campaign: ICampaign,
  rosterEntries: readonly ICampaignRosterEntry[],
): {
  finances: ICampaign['finances'];
  loans: readonly ICampaignLoan[];
  /** The loans whose instalment could not be paid today. */
  missedLoans: readonly ICampaignLoan[];
  costs: DailyCostBreakdown;
  /** Today's peacetime cost entries; they are not part of `costs`. */
  peacetime: readonly Transaction[];
} {
  const { options } = campaign;
  let finances = campaign.finances;

  // Count billable personnel for salary — from the roster
  // (the canonical source).
  // Injury and MIA statuses still draw salary; deaths, departures
  // and bondsmen do not.
  const personnelCount = rosterEntries.filter(isRosterPilotPaid).length;

  // Calculate salary costs
  let salaries = Money.ZERO;
  if (
    !options.useRoleBasedSalaries &&
    options.payForSalaries &&
    personnelCount > 0
  ) {
    const dailySalaryPerPerson = new Money(
      DEFAULT_DAILY_SALARY * options.salaryMultiplier,
    );
    salaries = dailySalaryPerPerson.multiply(personnelCount).rounded();

    finances = recordTransaction(finances, {
      id: `tx-salary-${campaign.currentDate.toISOString()}`,
      type: TransactionType.Expense,
      amount: salaries,
      date: campaign.currentDate,
      description: `Daily salaries for ${personnelCount} personnel`,
    });
  }

  // Count units for maintenance
  const rootForce = campaign.forces.get(campaign.rootForceId);
  const unitIds = (
    rootForce ? getAllUnits(rootForce, campaign.forces) : []
  ).filter((id) => !isSelfMaintained(campaign, id));
  const unitCount = unitIds.length;

  // Calculate maintenance costs
  let maintenance = Money.ZERO;
  const today = maintenanceToday(campaign);
  if (!options.useRoleBasedSalaries && today.charged && unitCount > 0) {
    maintenance = new Money(
      today.costOf(unitIds, planetaryCostShare(campaign, 'maintenance')),
    ).rounded();

    finances = recordTransaction(finances, {
      id: `tx-maintenance-${campaign.currentDate.toISOString()}`,
      type: TransactionType.Maintenance,
      amount: maintenance,
      date: campaign.currentDate,
      description: `Daily maintenance for ${plural(unitCount, 'unit')}`,
    });
  }

  // Service campaign loans — sum and debit each active loan's daily
  // repayment, then decrement the loan balances. Loans are
  // an additive optional campaign extension; a campaign with no loans
  // produces a zero repayment and an unchanged (empty) ledger.
  const campaignLoans = (campaign as ICampaignWithCommand).loans;
  const { repaid, nextLoans, missed } = applyLoanRepayments(
    campaignLoans,
    finances.balance.amount,
  );
  let loanRepayment = Money.ZERO;
  if (repaid > 0) {
    loanRepayment = new Money(repaid).rounded();

    finances = recordTransaction(finances, {
      id: `tx-loan-repayment-${campaign.currentDate.toISOString()}`,
      type: TransactionType.LoanPayment,
      amount: loanRepayment,
      date: campaign.currentDate,
      description: 'Loan repayment',
    });
  }

  // Peacetime running costs fall due on the first, in either salary mode.
  const peacetime = peacetimeCharges(campaign, campaign.currentDate);
  for (const tx of peacetime) {
    finances = recordTransaction(finances, tx);
  }

  const total = salaries.add(maintenance).add(loanRepayment);

  return {
    finances,
    loans: nextLoans,
    missedLoans: missed,
    peacetime,
    costs: {
      salaries,
      maintenance,
      loanRepayment,
      total,
      personnelCount,
      unitCount,
    },
  };
}
