/**
 * TransactionType - Campaign financial transaction type enumeration
 * Defines the types of financial transactions in a campaign.
 */

/**
 * Financial transaction type
 * Defines the category of a financial transaction
 */
export enum TransactionType {
  /** General income */
  Income = 'income',

  /** General expense */
  Expense = 'expense',

  /** Equipment repair cost */
  Repair = 'repair',

  /** Equipment maintenance cost */
  Maintenance = 'maintenance',

  /** Income from salvage */
  Salvage = 'salvage',

  /** Miscellaneous transaction */
  Miscellaneous = 'miscellaneous',

  /** Personnel salary payment */
  Salary = 'salary',

  /** Contract payment received */
  ContractPayment = 'contract_payment',

  /** Loan repayment */
  LoanPayment = 'loan_payment',

  /** Loan disbursement received */
  LoanDisbursement = 'loan_disbursement',

  /** Tax payment */
  Tax = 'tax',

  /** Overhead costs */
  Overhead = 'overhead',

  /** Food and housing expenses */
  FoodAndHousing = 'food_and_housing',

  /** Unit purchase */
  UnitPurchase = 'unit_purchase',

  /** Part purchase */
  PartPurchase = 'part_purchase',

  /** Turnover payout */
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
