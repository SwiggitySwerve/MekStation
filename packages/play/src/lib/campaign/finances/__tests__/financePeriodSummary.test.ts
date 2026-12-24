import type { Transaction } from '@/types/campaign/Transaction';

import {
  FinancePeriodChoice,
  financePeriodFor,
  summarizeFinancePeriod,
} from '@/lib/campaign/finances/financePeriodSummary';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

function tx(type: TransactionType, amount: number, date: string): Transaction {
  return {
    id: `${type}-${date}-${amount}`,
    type,
    amount: new Money(amount),
    date: new Date(date),
    description: type,
  };
}

const CURRENT = new Date('3025-03-15T00:00:00.000Z');

const LEDGER = [
  tx(TransactionType.ContractPayment, 900, '3025-01-31T23:59:59.000Z'),
  tx(TransactionType.LoanDisbursement, 1000, '3025-02-01T00:00:00.000Z'),
  tx(TransactionType.Salary, 300, '3025-02-28T23:59:59.000Z'),
  tx(TransactionType.Income, 500, '3025-03-01T00:00:00.000Z'),
  tx(TransactionType.Income, 40, '3025-03-10T00:00:00.000Z'),
  tx(TransactionType.LoanPayment, 100, '3025-03-10T00:00:00.000Z'),
  // An older entry with a fraction counts as the list shows it.
  tx(TransactionType.Maintenance, 200.5, '3025-03-15T12:00:00.000Z'),
];
const FINANCES = { balance: new Money(5000), transactions: LEDGER };

function summarize(choice: FinancePeriodChoice) {
  return summarizeFinancePeriod(FINANCES, financePeriodFor(choice, CURRENT));
}

describe('summarizeFinancePeriod', () => {
  it('keeps loans and refunds apart from each other this month', () => {
    const summary = summarize(FinancePeriodChoice.ThisMonth);
    expect(summary.transactionCount).toBe(4);
    // 40 is a refund, which the ledger records as income.
    expect(summary.income.amount).toBe(540);
    expect(summary.costs.amount).toBe(201);
    expect(summary.loansReceived.amount).toBe(0);
    expect(summary.loanPayments.amount).toBe(100);
    expect(summary.net.amount).toBe(239);
    expect(summary.closingBalance.amount).toBe(5000);
    expect(summary.openingBalance.amount).toBe(4761);
  });

  it('includes the first and last day of last month by UTC date', () => {
    const summary = summarize(FinancePeriodChoice.LastMonth);
    expect(summary.transactionCount).toBe(2);
    expect(summary.income.amount).toBe(0);
    expect(summary.loansReceived.amount).toBe(1000);
    expect(summary.costs.amount).toBe(300);
    expect(summary.net.amount).toBe(700);
    expect(summary.closingBalance.amount).toBe(4761);
    expect(summary.openingBalance.amount).toBe(4061);
  });

  it.each(Object.values(FinancePeriodChoice))(
    'balances opening plus net with closing for %s',
    (choice) => {
      const summary = summarize(choice);
      expect(summary.openingBalance.add(summary.net).centsValue).toBe(
        summary.closingBalance.centsValue,
      );
    },
  );

  it('covers the whole ledger for this year and all time', () => {
    for (const choice of [
      FinancePeriodChoice.ThisYear,
      FinancePeriodChoice.AllTime,
    ]) {
      const summary = summarize(choice);
      expect(summary.transactionCount).toBe(LEDGER.length);
      // Starting funds are the opening balance, not income.
      expect(summary.openingBalance.amount).toBe(3161);
    }
  });

  it('totals each category with its sign', () => {
    const { categories } = summarize(FinancePeriodChoice.ThisMonth);
    expect(categories.map(({ type, total }) => [type, total.amount])).toEqual([
      [TransactionType.Income, 540],
      [TransactionType.Maintenance, -201],
      [TransactionType.LoanPayment, -100],
    ]);
  });

  it('follows the sign of a game master correction', () => {
    const { income, costs, openingBalance } = summarizeFinancePeriod(
      {
        balance: new Money(700),
        transactions: [
          tx(TransactionType.Miscellaneous, 500, '3025-03-02T00:00:00.000Z'),
          tx(TransactionType.Income, -300, '3025-03-03T00:00:00.000Z'),
        ],
      },
      {},
    );
    expect([income, costs, openingBalance].map(({ amount }) => amount)).toEqual(
      [500, 300, 500],
    );
  });

  it('reports an empty period with an unchanged balance', () => {
    const summary = summarizeFinancePeriod(
      FINANCES,
      financePeriodFor(
        FinancePeriodChoice.LastMonth,
        new Date('3025-05-31T00:00:00.000Z'),
      ),
    );
    expect(summary.transactionCount).toBe(0);
    expect(summary.categories).toEqual([]);
    expect(summary.net.isZero()).toBe(true);
    expect(summary.openingBalance.amount).toBe(5000);
    expect(summary.closingBalance.amount).toBe(5000);
  });

  it('takes last month from January as December of the year before', () => {
    const period = financePeriodFor(
      FinancePeriodChoice.LastMonth,
      new Date('3025-01-31T00:00:00.000Z'),
    );
    expect(period.from?.toISOString().slice(0, 10)).toBe('3024-12-01');
    expect(period.to?.toISOString().slice(0, 10)).toBe('3024-12-31');
  });
});
