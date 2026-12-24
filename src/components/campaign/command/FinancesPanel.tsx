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

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, EmptyState, Input } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { computeDailyRepayment } from '@/types/campaign/CampaignLoan';
import { displayTransactionType } from '@/types/campaign/enums/TransactionType';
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

/**
 * The `campaign-finances` transaction ledger. Renders an empty state when
 * the campaign has no recorded transactions (design D7).
 */
function Ledger({ transactions }: LedgerProps): React.ReactElement {
  if (transactions.length === 0) {
    return (
      <EmptyState
        title="No Transactions Yet"
        message="The campaign ledger is empty. Daily costs, contract payouts, and loans will appear here."
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-2" data-testid="finances-ledger">
      {transactions.map((tx) => (
        <CampaignRow
          key={tx.id}
          title={withWholeCBills(tx.description)}
          data-testid={`ledger-row-${tx.id}`}
          facts={
            <>
              <CampaignFact icon="calendar" word="Date">
                {formatCampaignDate(new Date(tx.date))}
              </CampaignFact>
              <span>{displayTransactionType(tx.type)}</span>
            </>
          }
          actions={
            <span className="text-text-theme-primary font-mono text-sm">
              {tx.amount.format()}
            </span>
          }
        />
      ))}
    </div>
  );
}

// =============================================================================
// Outstanding Loans
// =============================================================================

interface OutstandingLoansProps {
  /** The campaign's active loans. */
  readonly loans: readonly ICampaignLoan[];
}

/**
 * The outstanding-loan ledger. Each active loan shows its remaining
 * balance and repayment schedule (design D3). Renders an empty state
 * when the campaign has no active loans.
 */
function OutstandingLoans({
  loans,
}: OutstandingLoansProps): React.ReactElement {
  if (loans.length === 0) {
    return (
      <EmptyState
        title="No Outstanding Loans"
        message="The campaign carries no debt. Take a loan below to raise capital."
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-2" data-testid="finances-loan-list">
      {loans.map((loan) => (
        <CampaignRow
          key={loan.id}
          title={`${new Money(loan.principal).format()} principal`}
          data-testid={`loan-row-${loan.id}`}
          facts={
            <>
              <CampaignFact icon="money" word="Remaining">
                {new Money(loan.remainingBalance).format()}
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
          actions={<Badge variant="amber">{loan.status}</Badge>}
        />
      ))}
    </div>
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
    <CampaignPanel title="Take a Loan" level={3} data-testid="take-loan-form">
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

        <Button
          type="submit"
          variant="primary"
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
    <div className="space-y-6" data-testid="finances-panel">
      <BalanceSummary balance={balance} dailyCost={dailyCost} />

      <FinanceSummarySection
        balance={balance}
        transactions={transactions}
        currentDate={currentDate}
      />

      <CampaignPanel title="Transaction Ledger">
        <Ledger transactions={transactions} />
      </CampaignPanel>

      <CampaignPanel title="Outstanding Loans">
        <OutstandingLoans loans={activeLoans} />
      </CampaignPanel>

      {loanRate === null ? null : (
        <TakeLoanForm
          defaultRate={loanRate}
          onTakeLoan={onTakeLoan}
          isSubmitting={isTakingLoan}
        />
      )}
    </div>
  );
}
