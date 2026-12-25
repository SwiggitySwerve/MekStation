import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ILoan } from '@/types/campaign/Loan';
import type { Transaction } from '@/types/campaign/Transaction';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  maintenanceToday,
  recordTransaction,
} from '@/lib/finances/FinanceService';
import { financialYearEndedBefore } from '@/lib/finances/financialYear';
import { makePayment, isLoanPaidOff } from '@/lib/finances/loanService';
import { isSelfMaintained } from '@/lib/finances/maintenanceCost';
import { calculateTotalMonthlySalary } from '@/lib/finances/salaryService';
import {
  calculateTaxes,
  calculateMonthlyOverhead,
  calculateFoodAndHousing,
} from '@/lib/finances/taxService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { getAllUnits } from '@/types/campaign/Force';
import { Money } from '@/types/campaign/Money';
import {
  housingRestsOnJourneys,
  paysForFood,
  paysForHousing,
} from '@/types/campaign/options/foodAndHousing';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  type IDayProcessor,
  type IDayProcessorResult,
  type IDayEvent,
  DayPhase,
  isFirstOfMonth,
  isFirstOfQuarter,
} from '../dayPipeline';
import { housingStandingMultiplier } from '../factionStanding/housingStanding';
import { planetaryCostShare } from '../planetaryCostReductions';
import { buildPilotLookup } from '../utils/pilotLookup';

interface FinancialStepResult {
  readonly events: IDayEvent[];
  readonly campaign: ICampaign;
}

function createTransactionEvent(
  txType: TransactionType,
  amount: Money,
  description: string,
  balance: Money,
): IDayEvent {
  return {
    type: 'transaction',
    description: `${description}: ${amount.format()}`,
    severity: balance.isNegative() ? 'warning' : 'info',
    data: {
      transactionType: txType,
      amount: amount.amount,
      description,
      balance: balance.amount,
    },
  };
}

/** Records a cost and tells it; a cost below half a C-bill is nothing. */
function charge(campaign: ICampaign, cost: Transaction): FinancialStepResult {
  const amount = cost.amount.rounded();
  if (amount.isZero()) return { events: [], campaign };
  const finances = recordTransaction(campaign.finances, cost);
  return {
    events: [
      createTransactionEvent(
        cost.type,
        amount,
        cost.description,
        finances.balance,
      ),
    ],
    campaign: { ...campaign, finances },
  };
}

function processMonthlySalaries(
  campaign: ICampaign,
  date: Date,
  entries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): FinancialStepResult {
  const salaryBreakdown = calculateTotalMonthlySalary(
    entries,
    pilots,
    campaign.options,
  );

  return charge(campaign, {
    id: `tx-salary-${date.toISOString()}`,
    type: TransactionType.Salary,
    amount: salaryBreakdown.total,
    date,
    description: `Monthly salaries for ${salaryBreakdown.personnelCount} personnel`,
  });
}

function processOverhead(
  campaign: ICampaign,
  date: Date,
  entries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): FinancialStepResult {
  const overhead = calculateMonthlyOverhead(entries, pilots, campaign.options);

  return charge(campaign, {
    id: `tx-overhead-${date.toISOString()}`,
    type: TransactionType.Overhead,
    amount: overhead,
    date,
    description: `Monthly overhead (${campaign.options.overheadPercent}% of salary)`,
  });
}

function processFoodAndHousing(
  campaign: ICampaign,
  date: Date,
  entries: readonly ICampaignRosterEntry[],
): FinancialStepResult {
  const { options, arrivesOn } = campaign;
  const travels = arrivesOn !== undefined && date < new Date(arrivesOn);
  const food = paysForFood(options);
  const housing =
    paysForHousing(options) && !(travels && housingRestsOnJourneys(options));
  const cost = calculateFoodAndHousing(
    entries,
    { food, housing },
    housingStandingMultiplier(campaign, date),
  );
  const what = [food && 'food', housing && 'housing'].filter(Boolean);

  return charge(campaign, {
    id: `tx-food-housing-${date.toISOString()}`,
    type: TransactionType.FoodAndHousing,
    amount: cost,
    date,
    description: `Monthly ${what.join(' and ')} costs`,
  });
}

function processLoanPayments(
  campaign: ICampaign,
  date: Date,
): FinancialStepResult {
  const loans = campaign.finances.loans;
  if (!loans || loans.length === 0 || !campaign.options.useLoanSystem) {
    return { events: [], campaign };
  }

  const events: IDayEvent[] = [];
  let paid = campaign;
  const updatedLoans: ILoan[] = [];

  for (const loan of loans) {
    if (isLoanPaidOff(loan)) {
      updatedLoans.push(loan);
      continue;
    }

    // As in `applyLoanRepayments`: it stays owed, and is tried again next month.
    if (paid.finances.balance.amount < loan.monthlyPayment.amount) {
      updatedLoans.push(loan);
      events.push({
        type: 'loan_missed',
        description: `Loan payment missed: ${loan.monthlyPayment.format()} for the loan of ${loan.principal.format()}`,
        severity: 'warning',
        data: { loanId: loan.id, amount: loan.monthlyPayment.amount },
      });
      continue;
    }

    const paymentResult = makePayment(loan);
    const step = charge(paid, {
      id: `tx-loan-${loan.id}-${date.toISOString()}`,
      type: TransactionType.LoanPayment,
      amount: paymentResult.paymentBreakdown.totalPayment,
      date,
      description: `Loan payment (${paymentResult.paymentBreakdown.principalPortion.format()} principal, ${paymentResult.paymentBreakdown.interestPortion.format()} interest)`,
    });
    paid = step.campaign;
    events.push(...step.events);
    updatedLoans.push(paymentResult.updatedLoan);
  }

  return {
    events,
    campaign: { ...paid, finances: { ...paid.finances, loans: updatedLoans } },
  };
}

/** Whether tax is collected on this day under the campaign's setting. */
function isTaxDay(campaign: ICampaign, date: Date): boolean {
  switch (campaign.options.taxFrequency) {
    case 'monthly':
      return isFirstOfMonth(date);
    case 'quarterly':
      return isFirstOfQuarter(date);
    default:
      return financialYearEndedBefore(campaign.options, date) !== undefined;
  }
}

function processTaxes(campaign: ICampaign, date: Date): FinancialStepResult {
  if (!isTaxDay(campaign, date)) return { events: [], campaign };

  const taxAmount = calculateTaxes(campaign);

  return charge(campaign, {
    id: `tx-tax-${date.toISOString()}`,
    type: TransactionType.Tax,
    amount: taxAmount,
    date,
    description: `Taxes (${campaign.options.taxRate}% on profits)`,
  });
}

function processDailyMaintenance(
  campaign: ICampaign,
  date: Date,
): FinancialStepResult {
  const rootForce = campaign.forces.get(campaign.rootForceId);
  if (!rootForce) {
    return { events: [], campaign };
  }

  const allUnitIds = getAllUnits(rootForce, campaign.forces).filter(
    (id) => !isSelfMaintained(campaign, id),
  );
  const unitCount = allUnitIds.length;
  const today = maintenanceToday(campaign, date);
  if (unitCount === 0 || !today.charged) {
    return { events: [], campaign };
  }

  const totalMaintenance = new Money(
    today.costOf(allUnitIds, planetaryCostShare(campaign, 'maintenance', date)),
  );

  return charge(campaign, {
    id: `tx-maintenance-${date.toISOString()}`,
    type: TransactionType.Maintenance,
    amount: totalMaintenance,
    date,
    description: `Daily maintenance for ${plural(unitCount, 'unit')}`,
  });
}

export function createFinancialProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'financial',
    phase: DayPhase.FINANCES,
    displayName: 'Financial Processing',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      // Salary and maintenance use mutually exclusive paths: this processor
      // handles role-based costs, while dailyCosts skips its flat costs in
      // that mode. Daily campaign-loan servicing always runs in dailyCosts;
      // the monthly amortized loans below belong to the separate finances ledger.
      if (!campaign.options.useRoleBasedSalaries) {
        return { events: [], campaign };
      }

      const events: IDayEvent[] = [];
      let updatedCampaign = campaign;

      const entries: readonly ICampaignRosterEntry[] =
        stores.roster.getState().pilots;
      const vault = stores.vault.getState().pilots;
      const pilots = buildPilotLookup(vault);

      if (isFirstOfMonth(date)) {
        const salaryResult = processMonthlySalaries(
          updatedCampaign,
          date,
          entries,
          pilots,
        );
        updatedCampaign = salaryResult.campaign;
        events.push(...salaryResult.events);

        const overheadResult = processOverhead(
          updatedCampaign,
          date,
          entries,
          pilots,
        );
        updatedCampaign = overheadResult.campaign;
        events.push(...overheadResult.events);

        const foodResult = processFoodAndHousing(
          updatedCampaign,
          date,
          entries,
        );
        updatedCampaign = foodResult.campaign;
        events.push(...foodResult.events);

        const loanResult = processLoanPayments(updatedCampaign, date);
        updatedCampaign = loanResult.campaign;
        events.push(...loanResult.events);

        const taxResult = processTaxes(updatedCampaign, date);
        updatedCampaign = taxResult.campaign;
        events.push(...taxResult.events);
      }

      const maintenanceResult = processDailyMaintenance(updatedCampaign, date);
      updatedCampaign = maintenanceResult.campaign;
      events.push(...maintenanceResult.events);

      return { events, campaign: updatedCampaign };
    },
  };
}
