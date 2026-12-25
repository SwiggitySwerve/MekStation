import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';

import {
  loanCollateral,
  loanLimits,
  loanRefusal,
} from '@/lib/campaign/finances/loanLimits';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { usePilotStore } from '@/stores/usePilotStore';
import { createCampaignLoan } from '@/types/campaign/CampaignLoan';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { logAction } from './campaignActionLog';
import {
  applyCampaignMutation,
  type ICommandActionResult,
} from './campaignCommandActions';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/** Inputs for taking a loan. */
export interface ITakeLoanParams {
  /** C-bills to borrow. */
  readonly principal: number;
  /** Fractional interest rate over the term, e.g. `0.10`. */
  readonly interestRate: number;
  /** Loan term in days. */
  readonly termDays: number;
  /** The game master books it whatever the lenders ask. */
  readonly withoutLimits?: boolean;
}

/**
 * Take a loan.
 *
 * Credits the principal to the balance via a `campaign-finances`
 * transaction and appends an `ICampaignLoan` with `dailyRepayment` fixed
 * at creation time (design D3 / D4). Marks the campaign dirty so the
 * persistence store auto-saves (design D6).
 *
 * Rejects a non-positive principal, a negative rate, or a non-positive
 * term — those would produce a nonsensical loan record (design D7) — and,
 * with Loan Limits on, what lenders refuse.
 *
 * @param params - principal, interest rate, term
 * @returns whether the loan was taken
 */
export function takeLoan(params: ITakeLoanParams): ICommandActionResult {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  // Validate inputs before touching the campaign — a bad loan request
  // fails gracefully rather than appending a corrupt loan record.
  if (params.principal <= 0) {
    return { applied: false, reason: 'Principal must be positive' };
  }
  if (params.interestRate < 0) {
    return { applied: false, reason: 'Interest rate cannot be negative' };
  }
  if (params.termDays <= 0) {
    return { applied: false, reason: 'Term must be at least one day' };
  }

  applyCampaignMutation((campaign) => {
    if (!campaign.options.useLoanSystem) {
      result = { applied: false, reason: 'Loans are off in this campaign.' };
      return null;
    }
    const limits = params.withoutLimits
      ? undefined
      : loanLimits(
          campaign,
          useCampaignRosterStore.getState().pilots,
          buildPilotLookup(usePilotStore.getState().pilots),
        );
    const refused = limits && loanRefusal(limits, params);
    if (refused) {
      result = { applied: false, reason: refused };
      return null;
    }
    const loan: ICampaignLoan = createCampaignLoan({
      id: `loan-${campaign.id}-${campaign.currentDate.getTime()}-${campaign.finances.transactions.length}`,
      principal: params.principal,
      interestRate: params.interestRate,
      termDays: params.termDays,
      takenOnDate: campaign.currentDate.toISOString(),
      ...(limits && {
        collateral: loanCollateral(
          limits,
          params.principal,
          params.interestRate,
        ),
      }),
    });

    // Credit the principal via a campaign-finances transaction (design D4).
    const principal = new Money(params.principal).rounded();
    const transaction = {
      id: `tx-loan-${loan.id}`,
      type: TransactionType.LoanDisbursement,
      amount: principal,
      date: campaign.currentDate,
      description: `Loan disbursement: ${principal.format()}`,
    };
    const finances = recordTransaction(campaign.finances, transaction);

    const nextLoans: readonly ICampaignLoan[] = [
      ...(campaign.loans ?? []),
      loan,
    ];

    result = { applied: true };
    logAction({
      id: `act-${loan.id}`,
      category: 'finances',
      message: transaction.description,
      payload: {
        event: 'income',
        amount: principal.amount,
        currency: 'C-bills',
      },
    });
    return {
      finances,
      loans: nextLoans,
    } as Partial<ICampaign>;
  });

  return result;
}
