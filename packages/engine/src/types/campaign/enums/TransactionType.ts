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
}
