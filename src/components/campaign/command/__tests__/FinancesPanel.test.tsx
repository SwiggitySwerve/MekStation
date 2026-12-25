/**
 * Finances Panel — render tests
 *
 * Covers the scenarios "Finances page shows balance
 * and ledger", "Outstanding loans are listed with their schedule", and
 * the take-loan form behaviour.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ILoanLimits } from '@/lib/campaign/finances/loanLimits';

import {
  SAMPLE_DAILY_COST,
  SAMPLE_LOANS,
  SAMPLE_TRANSACTIONS,
} from '@/stores/campaign/__fixtures__/commandFixtures';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { downloadTextFile } from '@/utils/downloadTextFile';

import { FinancesPanel } from '../FinancesPanel';

jest.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: jest.fn() }));

const EMPTY_DAILY = {
  perDay: [],
  total: 0,
  bills: [],
  unknownRunningCosts: 0,
  runwayDays: Infinity,
};

const CURRENT_DATE = new Date('3025-02-10T00:00:00.000Z');

describe('FinancesPanel', () => {
  it('shows the campaign balance', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(2_450_000)}
        transactions={SAMPLE_TRANSACTIONS}
        dailyCost={SAMPLE_DAILY_COST}
        activeLoans={SAMPLE_LOANS}
        loanRate={10}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    expect(screen.getByTestId('finances-balance')).toHaveTextContent(
      '2,450,000 C-bills',
    );
  });

  it('downloads the ledger as CSV, and offers nothing for an empty one', () => {
    const panel = (transactions: typeof SAMPLE_TRANSACTIONS) => (
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(900)}
        transactions={transactions}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />
    );
    const button = { name: 'Export Finances' };
    const { rerender } = render(panel([]));
    expect(screen.queryByRole('button', button)).toBeNull();

    rerender(
      panel([
        {
          id: 'pay',
          type: TransactionType.Salary,
          amount: new Money(100),
          date: new Date('3025-02-01T00:00:00.000Z'),
          description: 'Pay',
        },
      ]),
    );
    fireEvent.click(screen.getByRole('button', button));

    expect(downloadTextFile).toHaveBeenCalledWith({
      content:
        '"Date","Type","Description","Amount","Balance After"\r\n' +
        '"3025-02-01","Salary","Pay",-100,900\r\n',
      filename: 'finances-3025-02-10.csv',
      mimeType: 'text/csv;charset=utf-8',
    });
  });

  it('says the amount of a loan payment once, also for older entries', () => {
    const payment = (id: string, description: string, day: string) => ({
      id,
      type: TransactionType.LoanPayment,
      amount: new Money(3014),
      date: new Date(`3025-02-${day}T00:00:00.000Z`),
      description,
    });
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[
          payment('new', 'Loan repayment', '03'),
          payment('old', 'Loan repayment: 3,014.00 C-bills', '02'),
        ]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    const ledger = screen.getByTestId('finances-ledger');
    expect(within(ledger).getByText('Loan repayment')).toBeVisible();
    expect(ledger).toHaveTextContent('2 times');
    expect(ledger).toHaveTextContent('3,014 C-bills each');
  });

  it('sums older entries with fractions as it lists them', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(1000.2)}
        transactions={Array.from({ length: 15 }, (_, index) => ({
          id: `upkeep-${index}`,
          type: TransactionType.Maintenance,
          amount: new Money(2.68),
          date: new Date('3025-02-03T00:00:00.000Z'),
          description: 'Daily maintenance for 1 units',
        }))}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    const ledger = screen.getByTestId('finances-ledger');
    expect(ledger).toHaveTextContent('3 C-bills each');
    expect(ledger).toHaveTextContent('45 C-bills');
    expect(ledger).not.toHaveTextContent('40 C-bills');
  });

  it('says salaries and maintenance in the ledger with icons', () => {
    const entry = (id: string, type: TransactionType, description: string) => ({
      id,
      type,
      amount: new Money(10),
      date: new Date('3025-02-03T00:00:00.000Z'),
      description,
    });
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[
          entry(
            'pay',
            TransactionType.Salary,
            'Daily salaries for 5 personnel',
          ),
          entry(
            'upkeep',
            TransactionType.Maintenance,
            'Daily maintenance for 3 units',
          ),
        ]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    const icons = (id: string) =>
      Array.from(
        screen
          .getByTestId(`ledger-row-${id}`)
          .querySelectorAll('[data-icon-name]'),
        (icon) => icon.getAttribute('data-icon-name'),
      );
    // The message and the entry's type.
    expect(icons('pay')).toEqual(['calendar', 'salary', 'pilot', 'salary']);
    expect(icons('upkeep')).toEqual(['calendar', 'repair', 'mech', 'repair']);
    expect(screen.getByTestId('ledger-row-pay')).toHaveTextContent(
      'Daily Day salaries for 5 personnel',
    );
  });

  it.each([
    [TransactionType.ContractPayment, 'money-in', 'Contract Payment'],
    [TransactionType.Expense, 'money-out', 'Expense'],
    [TransactionType.LoanPayment, 'loan', 'Loan Payment'],
    [TransactionType.TurnoverPayout, 'sign-out', 'Turnover Payout'],
    [TransactionType.PartPurchase, 'purchase', 'Part Purchase'],
    [TransactionType.FoodAndHousing, 'food', 'Food & Housing'],
    [TransactionType.Rent, 'home', 'Rent'],
  ])('shows the type %s as its icon', (type, icon, name) => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[
          {
            id: 'one',
            type,
            amount: new Money(1),
            date: CURRENT_DATE,
            description: 'Salvage Rent',
          },
        ]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    const row = screen.getByTestId('ledger-row-one');
    expect(within(row).getByTitle(name)).toHaveTextContent(name);
    expect(row.querySelectorAll('[data-icon-name]')).toHaveLength(1);
    expect(row.querySelector(`[data-icon-name="${icon}"]`)).not.toBeNull();
    expect(row).toHaveTextContent('Salvage Rent');
  });

  it('shows a daily-cost projection including loan repayment', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={SAMPLE_DAILY_COST}
        activeLoans={SAMPLE_LOANS}
        loanRate={10}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    const costs = screen.getByTestId('finances-daily-cost');
    expect(costs).toHaveTextContent('14,514 C-bills');
    expect(costs).toHaveTextContent('Loan Repayment3,014 C-bills');
    expect(screen.getByTestId('finances-bills-month')).toHaveTextContent(
      'Charged on the 1st of Each MonthSalaries225,000 C-bills',
    );
    expect(screen.queryByTestId('finances-bills-week')).toBeNull();
  });

  it('marks a loan whose payment was missed', () => {
    const [loan] = SAMPLE_LOANS;
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[{ ...loan, overdue: true }]}
        loanRate={10}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    expect(screen.getByTestId(`loan-row-${loan.id}`)).toHaveTextContent(
      'overdue',
    );
  });

  it('lists outstanding loans with their repayment schedule', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={SAMPLE_DAILY_COST}
        activeLoans={SAMPLE_LOANS}
        loanRate={10}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    for (const loan of SAMPLE_LOANS) {
      expect(screen.getByTestId(`loan-row-${loan.id}`)).toBeInTheDocument();
    }
  });

  it('shows an empty ledger state when there are no transactions', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={10}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    // Two empty states render: ledger + outstanding loans.
    expect(screen.getByText('No Transactions Yet')).toBeInTheDocument();
  });

  it('submitting the take-loan form invokes onTakeLoan with parsed inputs', () => {
    const onTakeLoan = jest.fn();
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={10}
        onTakeLoan={onTakeLoan}
        onDefault={() => {}}
      />,
    );
    fireEvent.change(screen.getByTestId('loan-input-principal'), {
      target: { value: '500000' },
    });
    fireEvent.change(screen.getByTestId('loan-input-rate'), {
      target: { value: '8' },
    });
    fireEvent.change(screen.getByTestId('loan-input-term'), {
      target: { value: '200' },
    });
    fireEvent.click(screen.getByTestId('loan-submit'));

    expect(onTakeLoan).toHaveBeenCalledWith({
      principal: 500000,
      interestRate: 0.08,
      termDays: 200,
    });
  });

  it('says what lenders ask, and lets the game master do without', () => {
    const onTakeLoan = jest.fn();
    const limits = {
      lowestInterest: 10,
      longestYears: 3,
      longestDays: 1095,
      owned: 10_000_000,
      pledged: 0,
      securityAt: () => 210,
      mostAt: () => 700_000,
    };
    const panel = (loanLimits: ILoanLimits) => (
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={7}
        loanLimits={loanLimits}
        onTakeLoan={onTakeLoan}
        onDefault={() => {}}
      />
    );
    const { rerender } = render(panel({ ...limits, experience: 'Regular' }));
    expect(screen.getByTestId('loan-terms')).toHaveTextContent(
      'Regular company: at least 10% interest, up to 3 years.',
    );
    expect(screen.getByTestId('loan-most')).toHaveTextContent(
      'At 10% interest you can borrow up to 700,000 C-bills: a loan pledges 210% of its size, and your units and parts would sell for 10,000,000 C-bills.',
    );
    // The form starts with a loan the lenders give.
    expect(screen.getByTestId('loan-input-rate')).toHaveValue(10);
    expect(screen.getByTestId('loan-input-principal')).toHaveValue(700_000);
    expect(screen.getByTestId('loan-submit')).toBeEnabled();

    fireEvent.change(screen.getByTestId('loan-input-rate'), {
      target: { value: '0' },
    });
    expect(screen.getByTestId('loan-submit')).toBeDisabled();
    expect(
      screen.getByText('Lenders ask for at least 10% interest.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Book Without Limits'));
    fireEvent.click(screen.getByTestId('loan-submit'));
    expect(onTakeLoan).toHaveBeenCalledWith({
      principal: 700_000,
      interestRate: 0,
      termDays: 365,
      withoutLimits: true,
    });

    rerender(panel({ ...limits, pledged: 2_000_000 }));
    expect(screen.getByTestId('loan-terms')).toHaveTextContent(
      'Nobody on the payroll whose experience counts, so lenders ask the most: at least 10% interest, up to 3 years.',
    );
    expect(screen.getByTestId('loan-most')).toHaveTextContent(
      'of which 2,000,000 C-bills are pledged already.',
    );
  });

  it('shows a live daily-repayment preview in the take-loan form', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={10}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    expect(screen.getByTestId('loan-daily-preview')).toBeInTheDocument();
  });

  it('summarizes the period the player picks', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(5000)}
        transactions={[
          {
            id: 'jan',
            type: TransactionType.Salary,
            amount: new Money(300),
            date: new Date('3025-01-31T00:00:00.000Z'),
            description: 'January pay',
          },
          {
            id: 'feb',
            type: TransactionType.Income,
            amount: new Money(1000),
            date: new Date('3025-02-01T00:00:00.000Z'),
            description: 'February payout',
          },
        ]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    const summary = screen.getByTestId('finance-summary');
    const period = within(summary).getByLabelText('Period');
    const net = () => within(summary).getByTestId('finance-summary-net');

    expect(period).toHaveValue('this-month');
    expect(net()).toHaveTextContent('1,000 C-bills');

    fireEvent.change(period, { target: { value: 'last-month' } });
    expect(net()).toHaveTextContent('-300 C-bills');
    expect(within(summary).getByText('Salary')).toBeInTheDocument();

    fireEvent.change(period, { target: { value: 'all-time' } });
    expect(net()).toHaveTextContent('700 C-bills');
    expect(
      within(summary).getByTestId('finance-summary-opening'),
    ).toHaveTextContent('4,300 C-bills');
  });

  it('says so when the period has no transactions', () => {
    render(
      <FinancesPanel
        currentDate={CURRENT_DATE}
        balance={new Money(0)}
        transactions={[]}
        dailyCost={EMPTY_DAILY}
        activeLoans={[]}
        loanRate={null}
        onTakeLoan={() => {}}
        onDefault={() => {}}
      />,
    );
    expect(screen.getByTestId('finance-summary')).toHaveTextContent(
      'No transactions in this period.',
    );
  });
});
