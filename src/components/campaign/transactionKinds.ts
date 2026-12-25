import type { LogKind } from '@/components/ui/LogKind';

import { TransactionType } from '@/types/campaign/enums/TransactionType';

/** The log icon of each transaction type. */
export const TRANSACTION_KINDS: Readonly<Record<TransactionType, LogKind>> = {
  [TransactionType.Income]: 'moneyIn',
  [TransactionType.ContractPayment]: 'moneyIn',
  [TransactionType.LoanDisbursement]: 'moneyIn',
  [TransactionType.BattleLossCompensation]: 'moneyIn',
  [TransactionType.Expense]: 'moneyOut',
  [TransactionType.LoanPayment]: 'loan',
  [TransactionType.Miscellaneous]: 'finances',
  [TransactionType.Salary]: 'salary',
  [TransactionType.TurnoverPayout]: 'left',
  [TransactionType.Repair]: 'repair',
  [TransactionType.Maintenance]: 'maintenance',
  [TransactionType.Salvage]: 'salvage',
  [TransactionType.UnitPurchase]: 'bought',
  [TransactionType.PartPurchase]: 'bought',
  [TransactionType.Rent]: 'rent',
  [TransactionType.Tax]: 'tax',
  [TransactionType.Overhead]: 'overhead',
  [TransactionType.FoodAndHousing]: 'food',
};
