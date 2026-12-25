/**
 * Income, costs and net of the campaign ledger over a period.
 *
 * Which way a transaction moves the balance comes from `signFor`, the ledger's
 * one sign table. Days are campaign days: the UTC date of the saved instant
 * (see `campaignCalendar`).
 */

import type { IFinances } from '@/types/campaign/IFinances';

import { signFor } from '@/lib/finances/transactionSign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

export enum FinancePeriodChoice {
  ThisMonth = 'this-month',
  LastMonth = 'last-month',
  ThisYear = 'this-year',
  AllTime = 'all-time',
}

/** Campaign days, both inclusive. A missing end is unbounded. */
export interface IFinancePeriod {
  readonly from?: Date;
  readonly to?: Date;
}

export interface IFinancePeriodSummary {
  readonly openingBalance: Money;
  /** Money in, loan principal excluded. */
  readonly income: Money;
  /** Money out, loan payments excluded. */
  readonly costs: Money;
  readonly loansReceived: Money;
  /** Principal and interest: the ledger records one amount for both. */
  readonly loanPayments: Money;
  /** income - costs + loansReceived - loanPayments. */
  readonly net: Money;
  readonly closingBalance: Money;
  /** Signed total of each transaction type present, in enum order. */
  readonly categories: readonly {
    readonly type: TransactionType;
    readonly total: Money;
  }[];
  readonly transactionCount: number;
}

/** The days a period choice covers, counted from the campaign's current date. */
export function financePeriodFor(
  choice: FinancePeriodChoice,
  currentDate: Date,
): IFinancePeriod {
  const year = currentDate.getUTCFullYear();
  const month = currentDate.getUTCMonth();
  // setUTCFullYear, unlike Date.UTC, does not read years 0-99 as 1900-1999.
  const day = (monthIndex: number, dayOfMonth: number): Date => {
    const date = new Date(0);
    date.setUTCFullYear(year, monthIndex, dayOfMonth);
    return date;
  };
  switch (choice) {
    case FinancePeriodChoice.ThisMonth:
      return { from: day(month, 1), to: currentDate };
    case FinancePeriodChoice.LastMonth:
      return { from: day(month - 1, 1), to: day(month, 0) };
    case FinancePeriodChoice.ThisYear:
      return { from: day(0, 1), to: currentDate };
    case FinancePeriodChoice.AllTime:
      return {};
  }
}

/** The UTC day of a saved instant, which is a string in an older save. */
const campaignDay = (date: Date): string =>
  new Date(date).toISOString().slice(0, 10);

/** Whether an entry of this date belongs to the period. */
export const isInFinancePeriod = (
  date: Date,
  { from, to }: IFinancePeriod,
): boolean => {
  const day = campaignDay(date);
  return !(from && day < campaignDay(from)) && !(to && day > campaignDay(to));
};

/**
 * Sum the ledger over a period. The closing balance is the current balance
 * with every later transaction undone, so starting funds sit in the opening
 * balance and opening + net = closing.
 */
export function summarizeFinancePeriod(
  finances: Pick<IFinances, 'balance' | 'transactions'>,
  { from, to }: IFinancePeriod,
): IFinancePeriodSummary {
  const first = from && campaignDay(from);
  const last = to && campaignDay(to);

  let income = Money.ZERO;
  let costs = Money.ZERO;
  let loansReceived = Money.ZERO;
  let loanPayments = Money.ZERO;
  let later = Money.ZERO;
  let transactionCount = 0;
  const totals = new Map<TransactionType, Money>();

  for (const { type, amount: saved, date } of finances.transactions) {
    // Older entries hold fractions; the list shows them whole, so does the sum.
    const amount = saved.rounded();
    const dayOfEntry = campaignDay(date);
    if (first && dayOfEntry < first) continue;
    const effect = amount.multiply(signFor(type));
    if (last && dayOfEntry > last) {
      later = later.add(effect);
      continue;
    }
    transactionCount += 1;
    totals.set(type, (totals.get(type) ?? Money.ZERO).add(effect));
    if (type === TransactionType.LoanDisbursement) {
      loansReceived = loansReceived.add(amount);
    } else if (type === TransactionType.LoanPayment) {
      loanPayments = loanPayments.add(amount);
    } else if (effect.isNegative()) {
      // A game master's correction can take money away as signed income.
      costs = costs.subtract(effect);
    } else {
      income = income.add(effect);
    }
  }

  const net = income.subtract(costs).add(loansReceived).subtract(loanPayments);
  const closingBalance = finances.balance.rounded().subtract(later);

  return {
    openingBalance: closingBalance.subtract(net),
    income,
    costs,
    loansReceived,
    loanPayments,
    net,
    closingBalance,
    categories: Object.values(TransactionType).flatMap((type) => {
      const total = totals.get(type);
      return total ? [{ type, total }] : [];
    }),
    transactionCount,
  };
}
