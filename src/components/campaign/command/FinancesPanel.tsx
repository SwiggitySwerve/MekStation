/**
 * Finances Panel
 *
 * The Finances & Loans surface (CP2b — `add-campaign-command-ui`,
 * design D3). Renders the campaign balance, the `campaign-finances`
 * transaction ledger, a daily-cost projection, and the loan surface
 * (take a loan, view outstanding loans with their repayment schedule).
 *
 * The panel owns NO mutation: the take-loan action is a callback the page
 * wires to `campaignCommandActions.takeLoan`.
 *
 * @module components/campaign/command/FinancesPanel
 */

import React, { useState } from 'react';

import type { IDailyCostProjection } from '@/lib/campaign/campaignCommandSelectors';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { Transaction } from '@/types/campaign/Transaction';

import { campaignLogLine } from '@/components/campaign/campaignLogLine';
import { CampaignLogWords } from '@/components/campaign/CampaignLogRow';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, Disclosure, EmptyState, Input } from '@/components/ui';
import { KindSign, type LogKind } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import { computeDailyRepayment } from '@/types/campaign/CampaignLoan';
import {
  displayTransactionType,
  TransactionType,
} from '@/types/campaign/enums/TransactionType';
import { Money, withWholeCBills } from '@/types/campaign/Money';

import { FinanceSummarySection } from './FinanceSummarySection';

// =============================================================================
// Balance + Daily Cost
// =============================================================================

interface BalanceSummaryProps {
  /** Current campaign balance. */
  readonly balance: Money;
  /** Daily-cost projection. */
  readonly dailyCost: IDailyCostProjection;
}

/** What falls due on the first, and how many units it leaves out. */
function peacetimeLine({
  total,
  unknown,
}: NonNullable<IDailyCostProjection['peacetime']>): string {
  const line = `Peacetime running costs on the 1st of each month: ${new Money(total).format()}.`;
  if (unknown === 0) return line;
  return `${line} Not counted: ${unknown === 1 ? '1 unit' : `${unknown} units`} with unknown costs.`;
}

/**
 * The balance + daily-cost header. Shows the current C-bill balance and
 * the recurring daily drain (salary, maintenance, loan repayment).
 */
function BalanceSummary({
  balance,
  dailyCost,
}: BalanceSummaryProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <CampaignPanel title="Current Balance" data-testid="finances-balance">
        <p
          className={`text-2xl font-semibold ${
            balance.isNegative() ? 'text-red-400' : 'text-text-theme-primary'
          }`}
        >
          {balance.format()}
        </p>
      </CampaignPanel>

      <CampaignPanel
        title="Daily Cost Projection"
        data-testid="finances-daily-cost"
      >
        <p className="text-text-theme-primary text-2xl font-semibold">
          {new Money(dailyCost.total).format()}
        </p>
        <p className="text-text-theme-secondary mt-1 text-xs">
          Salaries {new Money(dailyCost.salaries).format()} · Maintenance{' '}
          {new Money(dailyCost.maintenance).format()} · Loan repayment{' '}
          <span data-testid="finances-daily-loan-repayment">
            {new Money(dailyCost.loanRepayment).format()}
          </span>
        </p>
        {dailyCost.peacetime ? (
          <p
            className="text-text-theme-secondary mt-1 text-xs"
            data-testid="finances-monthly-peacetime"
          >
            {peacetimeLine(dailyCost.peacetime)}
          </p>
        ) : null}
      </CampaignPanel>
    </div>
  );
}

// =============================================================================
// Transaction Ledger
// =============================================================================

interface LedgerProps {
  /** The transaction ledger, newest first. */
  readonly transactions: readonly Transaction[];
}

/** "February 2027", by the campaign's own calendar. */
function monthOf(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * The transactions month by month, and in a month the ones that say the same
 * with the same amount together. Order is kept: newest first.
 */
function groupLedger(
  transactions: readonly Transaction[],
): [string, Transaction[][]][] {
  const months = new Map<string, Map<string, Transaction[]>>();
  for (const tx of transactions) {
    const month = monthOf(new Date(tx.date));
    const groups = months.get(month) ?? new Map<string, Transaction[]>();
    months.set(month, groups);
    const key = `${tx.type}|${purpose(tx)}|${tx.amount.format()}`;
    const group = groups.get(key);
    if (group) group.push(tx);
    else groups.set(key, [tx]);
  }
  return [...months].map(([month, groups]) => [month, [...groups.values()]]);
}

/** What was paid for: older entries repeat their own amount at the end. */
function purpose({ description, amount }: Transaction): string {
  const text = displayPartNames(withWholeCBills(description));
  const repeated = `: ${amount.format()}`;
  return text.endsWith(repeated) ? text.slice(0, -repeated.length) : text;
}

const day = (tx: Transaction): string => formatCampaignDate(new Date(tx.date));

/** Transaction types that have a log icon; the others show their name. */
const TYPE_KINDS: Partial<Record<TransactionType, LogKind>> = {
  [TransactionType.Salary]: 'salary',
  [TransactionType.Maintenance]: 'maintenance',
};

/** What sort of transaction an entry is. */
function TypeName({
  type,
}: {
  readonly type: TransactionType;
}): React.ReactElement {
  const kind = TYPE_KINDS[type];
  const name = displayTransactionType(type);
  return kind ? <KindSign kind={kind} word={name} /> : <>{name}</>;
}

/** One transaction, or all of a month's alike ones with their sum. */
function LedgerLine({
  group,
}: {
  readonly group: readonly Transaction[];
}): React.ReactElement {
  const [latest] = group;
  const total = group.reduce(
    (sum, tx) => sum.add(tx.amount.rounded()),
    new Money(0),
  );
  const single = group.length === 1;
  return (
    <li
      data-testid={single ? `ledger-row-${latest.id}` : undefined}
      className="py-2"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-text-theme-primary min-w-0 text-sm [overflow-wrap:anywhere]">
          <CampaignLogWords
            parts={campaignLogLine('finances', purpose(latest)).parts}
            rowKind="finances"
          />
        </span>
        <span className="text-text-theme-primary shrink-0 text-sm tabular-nums">
          {total.format()}
        </span>
      </div>
      <p className="text-text-theme-secondary text-xs">
        {single ? day(latest) : `${group.length} times`} ·{' '}
        <TypeName type={latest.type} />
        {single ? '' : ` · ${latest.amount.format()} each`}
      </p>
      {single ? null : (
        <details className="text-xs">
          <summary className="text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-accent flex min-h-8 cursor-pointer items-center rounded underline focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11">
            Show Each Entry
          </summary>
          <ul className="text-text-theme-secondary space-y-1 text-xs">
            {group.map((tx) => (
              <li
                key={tx.id}
                data-testid={`ledger-row-${tx.id}`}
                className="flex justify-between gap-3 tabular-nums"
              >
                <span>{day(tx)}</span>
                <span>{tx.amount.format()}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/**
 * The `campaign-finances` transaction ledger, one fold per month with the
 * newest open. Renders an empty state when the campaign has no recorded
 * transactions (design D7).
 */
function Ledger({ transactions }: LedgerProps): React.ReactElement {
  if (transactions.length === 0) {
    return (
      <EmptyState
        title="No Transactions Yet"
        message="Daily costs, contract payouts and loans appear here as they happen."
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-2" data-testid="finances-ledger">
      {groupLedger(transactions).map(([month, groups], index) => (
        <MonthFold key={month} month={month} newest={index === 0}>
          <ul className="divide-border-theme-subtle divide-y">
            {groups.map((group) => (
              <LedgerLine key={group[0].id} group={group} />
            ))}
          </ul>
        </MonthFold>
      ))}
    </div>
  );
}

/** A month of the ledger; the newest starts open. */
function MonthFold({
  month,
  newest,
  children,
}: {
  readonly month: string;
  readonly newest: boolean;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(newest);
  return (
    <Disclosure title={month} open={open} onOpenChange={setOpen}>
      {children}
    </Disclosure>
  );
}

// =============================================================================
// Outstanding Loans
// =============================================================================

interface OutstandingLoansProps {
  /** The campaign's active loans. */
  readonly loans: readonly ICampaignLoan[];
  /** False when the campaign's options turned loans off. */
  readonly canBorrow: boolean;
}

/**
 * The outstanding-loan ledger. Each active loan shows its remaining
 * balance and repayment schedule (design D3). Renders an empty state
 * when the campaign has no active loans.
 */
function OutstandingLoans({
  loans,
  canBorrow,
}: OutstandingLoansProps): React.ReactElement {
  if (loans.length === 0) {
    return (
      <EmptyState
        title="No Outstanding Loans"
        message={
          canBorrow
            ? 'The campaign has no debt. Take a loan below to raise money.'
            : 'The campaign has no debt. Loans are off in Options.'
        }
        data-testid="command-empty"
      />
    );
  }

  return (
    <ul className="space-y-2" data-testid="finances-loan-list">
      {loans.map((loan) => (
        <CampaignRow
          key={loan.id}
          title={`${new Money(loan.principal).format()} Loan`}
          data-testid={`loan-row-${loan.id}`}
          facts={
            <>
              <CampaignFact icon="c-bills" word="Remaining">
                {new Money(loan.remainingBalance).format()} left
              </CampaignFact>
              <span>
                Repays {new Money(loan.dailyRepayment).format()} / day
              </span>
              <CampaignFact icon="clock" word="Term">
                {loan.termDays} days
              </CampaignFact>
              <span>Rate {(loan.interestRate * 100).toFixed(1)}%</span>
            </>
          }
          actions={
            <Badge variant="amber" className="capitalize">
              {loan.status}
            </Badge>
          }
        />
      ))}
    </ul>
  );
}

// =============================================================================
// Take-Loan Form
// =============================================================================

interface TakeLoanFormProps {
  /** The interest rate, in percent, the form starts with. */
  readonly defaultRate: number;
  /** Take-loan callback — invoked with principal, rate, and term. */
  readonly onTakeLoan: (params: {
    principal: number;
    interestRate: number;
    termDays: number;
  }) => void;
  /** True while a take-loan request is in flight. */
  readonly isSubmitting: boolean;
}

/**
 * The take-loan form — principal, interest rate, and term inputs with a
 * live daily-repayment preview computed from the same `computeDailyRepayment`
 * the loan record uses (design D4).
 */
function TakeLoanForm({
  defaultRate,
  onTakeLoan,
  isSubmitting,
}: TakeLoanFormProps): React.ReactElement {
  const [principal, setPrincipal] = useState('1000000');
  const [interestPercent, setInterestPercent] = useState(String(defaultRate));
  const [termDays, setTermDays] = useState('365');

  const principalNum = Number(principal) || 0;
  const rateNum = (Number(interestPercent) || 0) / 100;
  const termNum = Number(termDays) || 0;

  // Live preview of the fixed daily repayment (design D4 math).
  const previewDaily =
    principalNum > 0 && termNum > 0
      ? computeDailyRepayment(principalNum, rateNum, termNum)
      : 0;

  const isValid = principalNum > 0 && rateNum >= 0 && termNum > 0;

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!isValid) return;
    onTakeLoan({
      principal: principalNum,
      interestRate: rateNum,
      termDays: termNum,
    });
  };

  return (
    <CampaignPanel title="Take a Loan" data-testid="take-loan-form">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            label="Principal (C-bills)"
            type="number"
            min="1"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            data-testid="loan-input-principal"
          />
          <Input
            label="Interest Rate (%)"
            type="number"
            min="0"
            step="0.1"
            value={interestPercent}
            onChange={(e) => setInterestPercent(e.target.value)}
            data-testid="loan-input-rate"
          />
          <Input
            label="Term (Days)"
            type="number"
            min="1"
            value={termDays}
            onChange={(e) => setTermDays(e.target.value)}
            data-testid="loan-input-term"
          />
        </div>

        <p
          className="text-text-theme-secondary text-xs"
          data-testid="loan-daily-preview"
        >
          Daily repayment: {new Money(previewDaily).format()}
        </p>

        {isValid ? null : (
          <p id="loan-why" className="text-text-theme-secondary text-xs">
            Enter a principal and a term above zero.
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          aria-describedby={isValid ? undefined : 'loan-why'}
          disabled={!isValid || isSubmitting}
          data-testid="loan-submit"
        >
          {isSubmitting ? 'Processing…' : 'Take Loan'}
        </Button>
      </form>
    </CampaignPanel>
  );
}

// =============================================================================
// Panel
// =============================================================================

export interface FinancesPanelProps {
  /** Current campaign balance. */
  readonly balance: Money;
  /** The transaction ledger, newest first. */
  readonly transactions: readonly Transaction[];
  /** Daily-cost projection. */
  readonly dailyCost: IDailyCostProjection;
  /** The campaign's current date. */
  readonly currentDate: Date;
  /** The campaign's active loans. */
  readonly activeLoans: readonly ICampaignLoan[];
  /** Interest rate, in percent, a new loan starts with; null when loans are off. */
  readonly loanRate: number | null;
  /** Take-loan callback. */
  readonly onTakeLoan: (params: {
    principal: number;
    interestRate: number;
    termDays: number;
  }) => void;
  /** True while a take-loan request is in flight. */
  readonly isTakingLoan?: boolean;
}

/**
 * The Finances & Loans panel — balance + daily cost header, transaction
 * finance summary, ledger, outstanding loans, and the take-loan form.
 */
export function FinancesPanel({
  balance,
  transactions,
  dailyCost,
  currentDate,
  activeLoans,
  loanRate,
  onTakeLoan,
  isTakingLoan = false,
}: FinancesPanelProps): React.ReactElement {
  return (
    <div className="space-y-4" data-testid="finances-panel">
      <BalanceSummary balance={balance} dailyCost={dailyCost} />

      <section className="space-y-2">
        <h2 className="text-text-theme-primary text-base font-semibold">
          Outstanding Loans
        </h2>
        <OutstandingLoans loans={activeLoans} canBorrow={loanRate !== null} />
      </section>

      {loanRate === null ? null : (
        <TakeLoanForm
          defaultRate={loanRate}
          onTakeLoan={onTakeLoan}
          isSubmitting={isTakingLoan}
        />
      )}

      <FinanceSummarySection
        balance={balance}
        transactions={transactions}
        currentDate={currentDate}
      />

      <CampaignPanel title="Transaction Ledger">
        <Ledger transactions={transactions} />
      </CampaignPanel>
    </div>
  );
}
