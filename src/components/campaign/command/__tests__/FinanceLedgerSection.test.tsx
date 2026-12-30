import { render, screen } from '@testing-library/react';
import React from 'react';

import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { FinanceLedgerSection } from '../FinanceLedgerSection';

const entry = (id: string, date: Date, amount = 7) => ({
  id,
  type: TransactionType.Maintenance,
  amount: new Money(amount),
  date,
  description: `Order ${id}`,
});

const ledger = (transactions: ReturnType<typeof entry>[]) => (
  <FinanceLedgerSection
    currentDate={new Date('3025-02-01T00:00:00Z')}
    balance={new Money(0)}
    transactions={transactions}
  />
);

const months = () =>
  Array.from(
    screen
      .getByTestId('finances-ledger')
      .querySelectorAll<HTMLDetailsElement>(':scope > details'),
  );

const monthNames = () =>
  months().map((month) => month.querySelector('summary')?.textContent);

describe('FinanceLedgerSection', () => {
  it('sets up its date formats once, however long the ledger is', () => {
    const entries = Array.from({ length: 40 }, (_, index) =>
      entry(String(index), new Date(Date.UTC(3025, 0, 40 - index))),
    );
    // Both build a formatter, which costs far more than writing a date with it.
    const local = jest.spyOn(Date.prototype, 'toLocaleDateString');
    const intl = jest.spyOn(Intl, 'DateTimeFormat');
    let setups: number;
    try {
      render(ledger(entries));
      setups = local.mock.calls.length + intl.mock.calls.length;
    } finally {
      local.mockRestore();
      intl.mockRestore();
    }

    expect(screen.getAllByTestId(/^ledger-row-/)).toHaveLength(40);
    expect(setups).toBeLessThanOrEqual(2);
  });

  it('puts each entry under the UTC month of its date, unreadable dates too', () => {
    const dates = [
      new Date('3025-02-01T00:15:00Z'),
      new Date('3025-02-01T00:30:00+01:00'),
      new Date('3025-01-01T00:00:00Z'),
      new Date('unreadable'),
    ];
    render(ledger(dates.map((date, index) => entry(String(index), date))));

    expect(monthNames()).toEqual([
      'February 3025',
      'January 3025',
      'Invalid Date',
    ]);
    expect(months().map((month) => month.open)).toEqual([true, false, false]);
    const monthOfRow = [0, 1, 1, 2];
    for (const [index, date] of dates.entries()) {
      const row = screen.getByTestId(`ledger-row-${index}`);
      expect(months()[monthOfRow[index]]).toContainElement(row);
      expect(row).toHaveTextContent(
        date.toLocaleDateString(undefined, { timeZone: 'UTC' }),
      );
    }
  });

  it('shows an entry that is added or changed while the page is open', () => {
    const january = entry('old', new Date('3025-01-31T00:00:00Z'));
    const { rerender } = render(ledger([january]));

    rerender(
      ledger([
        entry('new', new Date('3025-02-01T00:00:00Z')),
        { ...january, amount: new Money(19) },
      ]),
    );

    expect(monthNames()).toEqual(['February 3025', 'January 3025']);
    expect(screen.getByTestId('ledger-row-new')).toHaveTextContent('7 C-bills');
    expect(screen.getByTestId('ledger-row-old')).toHaveTextContent(
      '19 C-bills',
    );
  });
});
