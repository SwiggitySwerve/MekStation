import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { Money } from '@/types/campaign/Money';
import type { Transaction } from '@/types/campaign/Transaction';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { missionPayoutOutcome } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { calculateTotalPayout } from '@/types/campaign/PaymentTerms';

import type { IDayEvent } from '../dayPipeline';

import { CLOSURE_PAYMENT } from '../contracts/contractPaymentIds';

/** Whether a finance transaction is the final payment of a closed contract. */
export function isContractClosurePayment(transactionId: string): boolean {
  return transactionId.startsWith(CLOSURE_PAYMENT);
}

/**
 * Apply final payment for a fulfilled contract. Returns the updated
 * finance bundle and a day event describing the payout.
 */
export function applyContractClosure(
  campaign: ICampaign,
  contract: IContract,
  nowIso: string,
): {
  balance: Money;
  transactions: Transaction[];
  event: IDayEvent;
} {
  const outcome = missionPayoutOutcome(contract.status);
  const payout = calculateTotalPayout(contract.paymentTerms, outcome).rounded();
  const txnId = `${CLOSURE_PAYMENT}${contract.id}-${nowIso}`;

  const { balance, transactions } = recordTransaction(campaign.finances, {
    id: txnId,
    type: TransactionType.Income,
    amount: payout,
    date: campaign.currentDate,
    description: `Final payment for contract ${contract.name} (${contract.status})`,
  });

  const event: IDayEvent = {
    type: 'contract_closed',
    description: `Contract "${contract.name}" closed (${contract.status}); paid ${payout.format()}`,
    severity: 'info',
    data: {
      contractId: contract.id,
      contractName: contract.name,
      status: contract.status,
      payoutAmount: payout.amount,
      employerId: contract.employerId,
      targetId: contract.targetId,
    },
  };

  return { balance, transactions, event };
}
