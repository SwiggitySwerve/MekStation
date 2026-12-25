import { TransactionType } from '@/types/campaign/enums/TransactionType';

/**
 * Which way each kind of transaction moves the balance: 1 adds, -1 takes away.
 * Amounts are saved without a sign, except a game master's funds correction
 * (`Miscellaneous`), whose amount is signed and added as it is
 * (GmCampaignInterventionPreview.ts).
 */
export const TRANSACTION_TYPE_SIGN: Readonly<Record<TransactionType, 1 | -1>> =
  {
    [TransactionType.Income]: 1,
    [TransactionType.Salvage]: 1,
    [TransactionType.LoanDisbursement]: 1,
    [TransactionType.ContractPayment]: 1,
    [TransactionType.BattleLossCompensation]: 1,
    [TransactionType.Expense]: -1,
    [TransactionType.Repair]: -1,
    [TransactionType.Maintenance]: -1,
    [TransactionType.Miscellaneous]: 1,
    [TransactionType.Salary]: -1,
    [TransactionType.LoanPayment]: -1,
    [TransactionType.Tax]: -1,
    [TransactionType.Overhead]: -1,
    [TransactionType.FoodAndHousing]: -1,
    [TransactionType.UnitPurchase]: -1,
    [TransactionType.PartPurchase]: -1,
    [TransactionType.TurnoverPayout]: -1,
    [TransactionType.Rent]: -1,
  };

/** The sign of a type; throws on a saved type this version does not know. */
export function signFor(type: TransactionType): 1 | -1 {
  const sign = TRANSACTION_TYPE_SIGN[type];
  if (sign === undefined) {
    throw new Error(
      `ledger invariant: unknown TransactionType "${String(type)}" has no reconciliation sign — extend TRANSACTION_TYPE_SIGN before reconciling a ledger that contains it.`,
    );
  }
  return sign;
}
