/**
 * Economy ledger invariants for the headless campaign fast-forward suites:
 * the balance is the starting balance plus every transaction, each with the
 * sign its type has in lib/finances/transactionSign.
 *
 * @module lib/campaign/fastForward/invariants/ledger
 */

import type { Transaction } from '@/types/campaign/Transaction';

import { signFor } from '@/lib/finances/transactionSign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { CLOSURE_PAYMENT } from '../../contracts/contractPaymentIds';

// =============================================================================
// Balance reconciliation
// =============================================================================

/**
 * Assert the campaign's ending balance equals the starting balance
 * adjusted by every transaction's signed amount (spec scenario:
 * "Balance reconciles per-type-signed"). Cents-based (via
 * `Money.centsValue`) so the comparison is exact, never float-fuzzy.
 *
 * @param startingBalance - balance before `transactions` were appended
 * @param transactions - the transactions appended during the run being checked
 * @param endingBalance - the campaign's actual balance after `transactions`
 */
export function assertLedgerReconciles(
  startingBalance: Money,
  transactions: readonly Transaction[],
  endingBalance: Money,
): void {
  const expectedCents = transactions.reduce(
    (cents, tx) => cents + signFor(tx.type) * tx.amount.centsValue,
    startingBalance.centsValue,
  );
  if (expectedCents !== endingBalance.centsValue) {
    const expected = Money.fromCents(expectedCents);
    throw new Error(
      `assertLedgerReconciles: ledger does not reconcile — starting balance ${startingBalance.format()} + ${transactions.length} signed transaction(s) expects ending balance ${expected.format()}, got ${endingBalance.format()} (delta ${Money.fromCents(endingBalance.centsValue - expectedCents).format()}).`,
    );
  }
}

// =============================================================================
// Contract payout exactly-once (bounded per D8 — see design R9)
// =============================================================================

/**
 * Assert a contract's closure payout posted exactly once: exactly one
 * `tx-contract-close-<contractId>-*` transaction in the ledger
 * (`contractClosure.ts:45`'s id format) AND exactly one membership of
 * `contractId` in `processedFulfilledContractIds`
 * (`postBattleProcessor.ts:224-226`). Only sound under the D8
 * bounded-contract-window fixture contract — a contract that can be
 * re-fought after first reaching terminal status will legitimately trip
 * this (R9: production's status-blind `getActiveContracts` + no
 * once-only guard on `applyContractClosure` is a documented gap, out of
 * this change's scope; fixtures bound contract windows so the shape is
 * unreachable in these suites rather than papered over here).
 */
export function assertContractPayoutExactlyOnce(
  contractId: string,
  transactions: readonly Transaction[],
  processedFulfilledContractIds: readonly string[],
): void {
  const closurePrefix = `${CLOSURE_PAYMENT}${contractId}-`;
  const payoutPostings = transactions.filter((tx) =>
    tx.id.startsWith(closurePrefix),
  );
  if (payoutPostings.length !== 1) {
    throw new Error(
      `assertContractPayoutExactlyOnce: contract ${contractId} has ${payoutPostings.length} closure posting(s) in the ledger (expected exactly 1) — ids: [${payoutPostings.map((t) => t.id).join(', ')}].`,
    );
  }
  const fulfilledCount = processedFulfilledContractIds.filter(
    (id) => id === contractId,
  ).length;
  if (fulfilledCount !== 1) {
    throw new Error(
      `assertContractPayoutExactlyOnce: contract ${contractId} appears ${fulfilledCount} time(s) in processedFulfilledContractIds (expected exactly 1).`,
    );
  }
}

// =============================================================================
// Salary-path mutual exclusion
// =============================================================================

/**
 * Assert exactly one salary path posted personnel costs across the run,
 * per `campaign.options.useRoleBasedSalaries` (spec scenario: "Exactly
 * one salary path posts"). The legacy path (`dailyCostsProcessor` /
 * `processDailyCosts`) posts salary as `TransactionType.Expense` with a
 * `tx-salary-*` id (`dailyCostsProcessing.ts:124-133`); the role-based
 * path (`financialProcessor`) posts `TransactionType.Salary`
 * (`financialProcessor.ts:71-77`). The two processors gate on the SAME
 * option in opposite directions (`dailyCostsProcessor.ts:18`,
 * `financialProcessor.ts:346`), so they are mutually exclusive by
 * construction — this assertion catches a regression in that gating,
 * not a normal-path condition.
 */
export function assertSalaryPathMutualExclusion(
  useRoleBasedSalaries: boolean,
  transactions: readonly Transaction[],
): void {
  const legacySalaryPosted = transactions.some(
    (tx) =>
      tx.type === TransactionType.Expense && tx.id.startsWith('tx-salary-'),
  );
  const roleBasedSalaryPosted = transactions.some(
    (tx) => tx.type === TransactionType.Salary,
  );
  if (useRoleBasedSalaries && legacySalaryPosted) {
    throw new Error(
      'assertSalaryPathMutualExclusion: useRoleBasedSalaries is true but the legacy flat-rate salary path (Expense, tx-salary-*) posted a transaction — dailyCostsProcessor should have no-opped.',
    );
  }
  if (!useRoleBasedSalaries && roleBasedSalaryPosted) {
    throw new Error(
      'assertSalaryPathMutualExclusion: useRoleBasedSalaries is false but the role-based salary path (Salary) posted a transaction — financialProcessor should have no-opped.',
    );
  }
}
