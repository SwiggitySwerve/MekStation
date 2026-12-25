import type { ICampaign } from '@/types/campaign/Campaign';

import { loanInstalment } from '@/types/campaign/CampaignLoan';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignDayStores } from '../campaignDayStores';

import { processDailyCosts } from '../dailyCostsProcessing';
import {
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  type IDayEvent,
} from '../dayPipeline';
import { payRent } from '../facilities/rentals';
import { payBays } from '../facilities/repairBays';
import { asEventDataRecord } from '../utils/processorHelpers';

export function createDailyCostsProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'dailyCosts',
    phase: DayPhase.FINANCES,
    displayName: 'Daily Costs',

    process(before: ICampaign, date: Date): IDayProcessorResult {
      const facilities = payRent(before, date);
      const { campaign, news } = payBays(facilities.campaign, date);
      const rent: IDayEvent[] = [...facilities.news, ...news].map(
        ({ text, amount }) => ({
          type: 'transaction',
          description: text,
          severity:
            amount === undefined ? ('warning' as const) : ('info' as const),
          data: { transactionType: TransactionType.Rent, amount },
        }),
      );
      const result = processDailyCosts(
        campaign,
        stores.roster.getState().pilots,
      );

      const { peacetime } = result;
      if (
        result.costs.total.isZero() &&
        result.loans.length === 0 &&
        peacetime.length === 0
      ) {
        return { events: rent, campaign };
      }

      const events: IDayEvent[] = [...rent];

      if (result.costs.total.amount > 0) {
        events.push({
          type: 'daily_costs',
          description: `Daily costs: ${result.costs.total.format()} (${result.costs.personnelCount} personnel, ${plural(result.costs.unitCount, 'unit')})`,
          severity: result.finances.balance.isNegative() ? 'warning' : 'info',
          data: asEventDataRecord(result.costs),
        });
      }

      for (const loan of result.missedLoans) {
        events.push({
          type: 'loan_missed',
          description: `Loan payment missed: ${new Money(loanInstalment(loan)).format()} for the loan of ${new Money(loan.principal).format()}`,
          severity: 'warning',
          data: { loanId: loan.id, amount: loanInstalment(loan) },
        });
      }

      // One event a bill, as financialProcessor tells payroll and food.
      let balance = result.finances.balance;
      for (const tx of peacetime) balance = balance.add(tx.amount);
      for (const tx of peacetime) {
        balance = balance.subtract(tx.amount);
        events.push({
          type: 'transaction',
          description: `${tx.description}: ${tx.amount.format()}`,
          severity: balance.isNegative() ? 'warning' : 'info',
          data: {
            transactionType: tx.type,
            amount: tx.amount.amount,
            description: tx.description,
            balance: balance.amount,
          },
        });
      }

      // Spread the updated loan ledger alongside finances so loan
      // repayment advances the
      // loan `remainingBalance` / `status` on the persisted campaign.
      const updatedCampaign: ICampaign = {
        ...campaign,
        finances: result.finances,
        loans: result.loans,
      } as ICampaign;

      return { events, campaign: updatedCampaign };
    },
  };
}
