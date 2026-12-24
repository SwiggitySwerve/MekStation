import type { IFinances } from '@/types/campaign/IFinances';
import type { Transaction } from '@/types/campaign/Transaction';

import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { recordTransaction } from '../FinanceService';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestFinances(overrides?: Partial<IFinances>): IFinances {
  return {
    transactions: [],
    balance: Money.ZERO,
    ...overrides,
  };
}

function createTestTransaction(overrides?: Partial<Transaction>): Transaction {
  return {
    id: 'tx-001',
    type: TransactionType.Income,
    amount: new Money(1000),
    date: new Date('3025-06-15T00:00:00Z'),
    description: 'Test transaction',
    ...overrides,
  };
}

// =============================================================================
// recordTransaction Tests
// =============================================================================

describe('recordTransaction', () => {
  it('records whole C-bills, so the entries add up to the balance', () => {
    let finances = createTestFinances({ balance: new Money(1000) });
    for (let day = 0; day < 15; day++)
      finances = recordTransaction(
        finances,
        createTestTransaction({
          type: TransactionType.Maintenance,
          amount: new Money(2.68),
        }),
      );
    expect(finances.transactions.map(({ amount }) => amount.amount)).toEqual(
      Array(15).fill(3),
    );
    expect(finances.balance.amount).toBe(1000 - 15 * 3);
  });

  it('drops the fraction of an older balance with the next entry', () => {
    const { balance } = recordTransaction(
      createTestFinances({ balance: new Money(4_997_832.8) }),
      createTestTransaction({ amount: new Money(100) }),
    );
    expect(balance.amount).toBe(4_997_933);
  });

  it.each([TransactionType.ContractPayment, TransactionType.LoanDisbursement])(
    'adds a %s and keeps the loans',
    (type) => {
      const loans: IFinances['loans'] = [];
      const result = recordTransaction(
        createTestFinances({ loans }),
        createTestTransaction({ type, amount: new Money(700) }),
      );
      expect(result.balance.amount).toBe(700);
      expect(result.loans).toBe(loans);
    },
  );

  it('should add an income transaction and increase balance', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Income,
      amount: new Money(500),
    });

    const result = recordTransaction(finances, tx);

    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0]).toEqual(tx);
    expect(result.balance.amount).toBe(1500);
  });

  it('should add an expense transaction and decrease balance', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Expense,
      amount: new Money(300),
    });

    const result = recordTransaction(finances, tx);

    expect(result.transactions).toHaveLength(1);
    expect(result.balance.amount).toBe(700);
  });

  it('should add a salvage transaction and increase balance', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Salvage,
      amount: new Money(200),
    });

    const result = recordTransaction(finances, tx);

    expect(result.transactions).toHaveLength(1);
    expect(result.balance.amount).toBe(1200);
  });

  it('should add a repair transaction and decrease balance', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Repair,
      amount: new Money(150),
    });

    const result = recordTransaction(finances, tx);

    expect(result.transactions).toHaveLength(1);
    expect(result.balance.amount).toBe(850);
  });

  it('should add a maintenance transaction and decrease balance', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Maintenance,
      amount: new Money(100),
    });

    const result = recordTransaction(finances, tx);

    expect(result.balance.amount).toBe(900);
  });

  it('should add a miscellaneous transaction and decrease balance', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Miscellaneous,
      amount: new Money(50),
    });

    const result = recordTransaction(finances, tx);

    expect(result.balance.amount).toBe(950);
  });

  it('should handle multiple transactions sequentially', () => {
    let finances = createTestFinances({ balance: new Money(10000) });

    const income = createTestTransaction({
      id: 'tx-1',
      type: TransactionType.Income,
      amount: new Money(5000),
    });
    finances = recordTransaction(finances, income);

    const expense = createTestTransaction({
      id: 'tx-2',
      type: TransactionType.Expense,
      amount: new Money(3000),
    });
    finances = recordTransaction(finances, expense);

    expect(finances.transactions).toHaveLength(2);
    expect(finances.balance.amount).toBe(12000);
  });

  it('should not mutate the original finances object', () => {
    const original = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Income,
      amount: new Money(500),
    });

    const result = recordTransaction(original, tx);

    expect(original.transactions).toHaveLength(0);
    expect(original.balance.amount).toBe(1000); // Original unchanged
    expect(result).not.toBe(original);
  });

  it('should allow balance to go negative', () => {
    const finances = createTestFinances({ balance: new Money(100) });
    const tx = createTestTransaction({
      type: TransactionType.Expense,
      amount: new Money(500),
    });

    const result = recordTransaction(finances, tx);

    expect(result.balance.amount).toBe(-400);
    expect(result.balance.isNegative()).toBe(true);
  });

  it('should handle zero-amount transactions', () => {
    const finances = createTestFinances({ balance: new Money(1000) });
    const tx = createTestTransaction({
      type: TransactionType.Income,
      amount: Money.ZERO,
    });

    const result = recordTransaction(finances, tx);

    expect(result.transactions).toHaveLength(1);
    expect(result.balance.amount).toBe(1000);
  });
});
