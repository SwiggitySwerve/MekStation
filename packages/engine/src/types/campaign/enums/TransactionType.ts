/**
 * TransactionType - Campaign financial transaction type enumeration
 * Defines the types of financial transactions in a campaign.
 */

/**
 * Financial transaction type
 * Defines the category of a financial transaction
 */
export enum TransactionType {
  Income = 'income',

  Expense = 'expense',

  Repair = 'repair',

  Maintenance = 'maintenance',

  /** Income from salvage */
  Salvage = 'salvage',

  Miscellaneous = 'miscellaneous',

  Salary = 'salary',

  /** Contract payment received */
  ContractPayment = 'contract_payment',

  LoanPayment = 'loan_payment',

  /** Loan disbursement received */
  LoanDisbursement = 'loan_disbursement',

  Tax = 'tax',

  Overhead = 'overhead',

  FoodAndHousing = 'food_and_housing',

  UnitPurchase = 'unit_purchase',

  PartPurchase = 'part_purchase',

  TurnoverPayout = 'turnover_payout',

  /** The employer's share of the price of a unit lost in battle */
  BattleLossCompensation = 'battle_loss_compensation',

  /** Facilities rented for a contract */
  Rent = 'rent',
}

/**
 * Display name for TransactionType
 */
export function displayTransactionType(type: TransactionType): string {
  const displayNames: Record<TransactionType, string> = {
    [TransactionType.Income]: 'Income',
    [TransactionType.Expense]: 'Expense',
    [TransactionType.Repair]: 'Repair',
    [TransactionType.Maintenance]: 'Maintenance',
    [TransactionType.Salvage]: 'Salvage',
    [TransactionType.Miscellaneous]: 'Miscellaneous',
    [TransactionType.Salary]: 'Salary',
    [TransactionType.ContractPayment]: 'Contract Payment',
    [TransactionType.LoanPayment]: 'Loan Payment',
    [TransactionType.LoanDisbursement]: 'Loan Disbursement',
    [TransactionType.Tax]: 'Tax',
    [TransactionType.Overhead]: 'Overhead',
    [TransactionType.FoodAndHousing]: 'Food & Housing',
    [TransactionType.UnitPurchase]: 'Unit Purchase',
    [TransactionType.PartPurchase]: 'Part Purchase',
    [TransactionType.TurnoverPayout]: 'Turnover Payout',
    [TransactionType.BattleLossCompensation]: 'Battle Loss Compensation',
    [TransactionType.Rent]: 'Rent',
  };
  return displayNames[type] ?? type;
}
