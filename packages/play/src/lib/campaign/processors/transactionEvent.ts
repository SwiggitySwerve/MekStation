import type { TransactionType } from '@/types/campaign/enums/TransactionType';
import type { Money } from '@/types/campaign/Money';

import type { IDayEvent } from '../dayPipeline';

/** The day event for one ledger entry; a warning when `balance` is below zero. */
export function createTransactionEvent(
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
