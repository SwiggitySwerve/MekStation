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

import type { ICommandActionResult } from './campaignCommandActions';
import type { MaybePromise } from './useCampaignStore.types';

import { logAction } from './campaignActionLog';
import { saveHostChoice } from './contractBattleActions';
import { isPromiseLike } from './maybePromise';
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
 * Take a loan. A nonsensical one is refused; with Loan Limits on, so is what
 * lenders refuse. It is logged once a co-op campaign has saved it.
 */
export function takeLoan(
  params: ITakeLoanParams,
): MaybePromise<ICommandActionResult> {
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

  let entry: Parameters<typeof logAction>[0] | undefined;
  const answer = saveHostChoice((campaign) => {
    if (!campaign.options.useLoanSystem)
      return 'Loans are off in this campaign.';
    const limits = params.withoutLimits
      ? undefined
      : loanLimits(
          campaign,
          useCampaignRosterStore.getState().pilots,
          buildPilotLookup(usePilotStore.getState().pilots),
        );
    const refused = limits && loanRefusal(limits, params);
    if (refused) return refused;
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

    entry = {
      campaign,
      id: `act-${loan.id}`,
      category: 'finances',
      message: transaction.description,
      payload: {
        event: 'income',
        amount: principal.amount,
        currency: 'C-bills',
      },
    };
    return {
      finances,
      loans: nextLoans,
    } as Partial<ICampaign>;
  });
  const logged = (result: ICommandActionResult): ICommandActionResult => {
    if (result.applied && entry) logAction(entry);
    return result;
  };
  return isPromiseLike(answer) ? answer.then(logged) : logged(answer);
}
