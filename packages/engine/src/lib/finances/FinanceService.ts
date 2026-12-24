/**
 * FinanceService - Financial operations for campaign management
 *
 * recordTransaction adds a transaction to campaign finances. It returns a new
 * IFinances object and leaves the input unchanged.
 *
 * @module lib/finances/FinanceService
 */

import type { IFinances } from '@/types/campaign/IFinances';
import type { Transaction } from '@/types/campaign/Transaction';

import { TransactionType } from '@/types/campaign/enums/TransactionType';

// =============================================================================
// Constants
// =============================================================================

/** Default daily salary per person in C-bills */
export const DEFAULT_DAILY_SALARY = 50;

// =============================================================================
// recordTransaction
// =============================================================================

/**
 * Records a transaction in the campaign finances.
 *
 * Adds the transaction to the transactions array and updates the balance.
 * Only Income, Salvage and BattleLossCompensation add money here. LoanDisbursement and ContractPayment
 * would be subtracted, so credit those to the balance directly. The full sign
 * table is TRANSACTION_TYPE_SIGN in fastForward/invariants/ledger.ts.
 *
 * @param finances - Current finances state
 * @param transaction - The transaction to record
 * @returns Updated IFinances with the new transaction and adjusted balance
 *
 * @example
 * const updated = recordTransaction(finances, {
 *   id: 'tx-001',
 *   type: TransactionType.Income,
 *   amount: new Money(50000),
 *   date: new Date(),
 *   description: 'Contract payment',
 * });
 */
export function recordTransaction(
  finances: IFinances,
  transaction: Transaction,
): IFinances {
  const updatedTransactions = [...finances.transactions, transaction];

  // Income adds to balance, all other types subtract
  const isIncome =
    transaction.type === TransactionType.Income ||
    transaction.type === TransactionType.Salvage ||
    transaction.type === TransactionType.BattleLossCompensation;

  const updatedBalance = isIncome
    ? finances.balance.add(transaction.amount)
    : finances.balance.subtract(transaction.amount);

  return {
    transactions: updatedTransactions,
    balance: updatedBalance,
  };
}
