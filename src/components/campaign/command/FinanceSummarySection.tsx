/**
 * The Finance Summary section of the Finances page: opening balance, income,
 * costs, net and closing balance for a period the player picks.
 *
 * @module components/campaign/command/FinanceSummarySection
 */

import React, { useState } from 'react';

import type { Transaction } from '@/types/campaign/Transaction';

import { Card, Select } from '@/components/ui';
import {
  FinancePeriodChoice,
  financePeriodFor,
  summarizeFinancePeriod,
} from '@/lib/campaign/finances/financePeriodSummary';
import { displayTransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

const PERIOD_LABELS: Record<FinancePeriodChoice, string> = {
  [FinancePeriodChoice.ThisMonth]: 'This Month',
  [FinancePeriodChoice.LastMonth]: 'Last Month',
  [FinancePeriodChoice.ThisYear]: 'This Year',
  [FinancePeriodChoice.AllTime]: 'All Time',
};

const PERIOD_OPTIONS = Object.values(FinancePeriodChoice).map((value) => ({
  value,
  label: PERIOD_LABELS[value],
}));

interface AmountRowProps {
  readonly label: string;
  readonly amount: Money;
  readonly testId?: string;
}

/** A label with its amount at the right; wraps when both do not fit. */
function AmountRow({
  label,
  amount,
  testId,
}: AmountRowProps): React.ReactElement {
  return (
    <div
      className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"
      data-testid={testId}
    >
      <dt className="text-text-theme-secondary">{label}</dt>
      <dd className="text-text-theme-primary ml-auto font-mono">
        {amount.format()}
      </dd>
    </div>
  );
}

export interface FinanceSummarySectionProps {
  /** Current campaign balance. */
  readonly balance: Money;
  /** The whole transaction ledger. */
  readonly transactions: readonly Transaction[];
  /** The campaign's current date, which the periods count from. */
  readonly currentDate: Date;
}

export function FinanceSummarySection({
  balance,
  transactions,
  currentDate,
}: FinanceSummarySectionProps): React.ReactElement {
  const [choice, setChoice] = useState(FinancePeriodChoice.ThisMonth);
  const summary = summarizeFinancePeriod(
    { balance, transactions: [...transactions] },
    financePeriodFor(choice, currentDate),
  );

  return (
    <section data-testid="finance-summary">
      <h2 className="text-text-theme-primary mb-3 text-lg font-semibold">
        Finance Summary
      </h2>
      <Card className="space-y-4 p-4">
        <div className="sm:max-w-xs">
          <Select
            label="Period"
            options={PERIOD_OPTIONS}
            value={choice}
            onChange={(e) => {
              const next = Object.values(FinancePeriodChoice).find(
                (value) => value === e.target.value,
              );
              if (next) setChoice(next);
            }}
          />
        </div>

        {summary.transactionCount === 0 ? (
          <p className="text-text-theme-secondary text-sm">
            No transactions in this period.
          </p>
        ) : (
          <>
            <dl className="space-y-1">
              <AmountRow
                label="Opening Balance"
                amount={summary.openingBalance}
                testId="finance-summary-opening"
              />
              <AmountRow label="Income" amount={summary.income} />
              <AmountRow label="Costs" amount={summary.costs} />
              <AmountRow
                label="Loans Received"
                amount={summary.loansReceived}
              />
              <AmountRow label="Loan Payments" amount={summary.loanPayments} />
              <AmountRow
                label="Net"
                amount={summary.net}
                testId="finance-summary-net"
              />
              <AmountRow
                label="Closing Balance"
                amount={summary.closingBalance}
              />
            </dl>

            <div>
              <h3 className="text-text-theme-primary mb-1 text-sm font-semibold">
                By Category
              </h3>
              <dl className="space-y-1">
                {summary.categories.map(({ type, total }) => (
                  <AmountRow
                    key={type}
                    label={displayTransactionType(type)}
                    amount={total}
                  />
                ))}
              </dl>
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
