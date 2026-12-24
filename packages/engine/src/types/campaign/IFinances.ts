/**
 * IFinances interface for campaign finances
 * Represents the financial state of a campaign
 */

import type { ILoan } from './Loan';
import type { Money } from './Money';
import type { Transaction } from './Transaction';

export interface IFinances {
  transactions: Transaction[];
  balance: Money;
  loans?: ILoan[];
}
