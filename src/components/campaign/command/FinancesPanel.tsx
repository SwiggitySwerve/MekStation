/**
 * Finances Panel
 *
 * The Finances & Loans surface (CP2b — `add-campaign-command-ui`,
 * design D3). Renders the campaign balance, the `campaign-finances`
 * transaction ledger, a daily-cost projection, and the loan surface
 * (take a loan, view outstanding loans with their repayment schedule).
 *
 * The panel owns NO mutation: the take-loan action is a callback the page
 * wires to `loanActions.takeLoan`.
 *
 * @module components/campaign/command/FinancesPanel
 */

import React from 'react';

import type { IDailyCostProjection } from '@/lib/campaign/dailyCostProjection';
import type { ILoanLimits } from '@/lib/campaign/finances/loanLimits';
import type { ITakeLoanParams } from '@/stores/campaign/loanActions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { Transaction } from '@/types/campaign/Transaction';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Badge, Button, EmptyState } from '@/components/ui';
import { paymentPossible } from '@/lib/campaign/finances/loanDefault';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { FinanceLedgerSection } from './FinanceLedgerSection';
import { FinanceSummarySection } from './FinanceSummarySection';
import { TakeLoanForm } from './TakeLoanForm';

// =============================================================================
// Balance + Daily Cost
// =============================================================================

interface BalanceSummaryProps {
  /** Current campaign balance. */
  readonly balance: Money;
  /** Daily-cost projection. */
  readonly dailyCost: IDailyCostProjection;
}

const BILL_DAYS = [
  { due: 'month', when: 'Charged on the 1st of Each Month' },
  { due: 'week', when: 'Charged Each Monday' },
] as const;

/** The costs by name, one a line. */
function CostList({
  costs,
}: {
  readonly costs: IDailyCostProjection['perDay'];
}): React.ReactElement {
  return (
    <CampaignFactList
      className="mt-2"
      facts={costs.map(({ label, amount }) => ({
        label,
        value: new Money(amount).format(),
      }))}
    />
  );
}

/**
 * The balance, what an average day costs, and the bills that come in one go.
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
        title="Average Daily Cost"
        data-testid="finances-daily-cost"
      >
        <p className="text-text-theme-primary text-2xl font-semibold">
          {new Money(dailyCost.total).format()}
        </p>
        {dailyCost.perDay.length > 0 && <CostList costs={dailyCost.perDay} />}
        {BILL_DAYS.map(({ due, when }) => {
          const bills = dailyCost.bills.filter((bill) => bill.due === due);
          return bills.length > 0 ? (
            <div
              key={due}
              className="mt-3"
              data-testid={`finances-bills-${due}`}
            >
              <h3 className="text-text-theme-primary text-sm font-semibold">
                {when}
              </h3>
              <CostList costs={bills} />
            </div>
          ) : null;
        })}
        {dailyCost.unknownRunningCosts > 0 && (
          <p className="text-text-theme-secondary mt-1 text-xs">
            Not counted: {plural(dailyCost.unknownRunningCosts, 'unit')} with
            unknown running costs.
          </p>
        )}
      </CampaignPanel>
    </div>
  );
}

// =============================================================================
// Outstanding Loans
// =============================================================================

interface OutstandingLoansProps {
  readonly balance: Money;
  /** The campaign's active loans. */
  readonly loans: readonly ICampaignLoan[];
  /** False when the campaign's options turned loans off. */
  readonly canBorrow: boolean;
  readonly onDefault: (loan: ICampaignLoan) => void;
}

/**
 * The outstanding-loan ledger. Each active loan shows its remaining
 * balance and repayment schedule (design D3). Renders an empty state
 * when the campaign has no active loans.
 */
function OutstandingLoans({
  loans,
  balance,
  canBorrow,
  onDefault,
}: OutstandingLoansProps): React.ReactElement {
  if (loans.length === 0) {
    return (
      <EmptyState
        title="No Outstanding Loans"
        message={
          canBorrow
            ? 'The campaign has no debt.'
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
                {plural(loan.termDays, 'day')}
              </CampaignFact>
              <span>Rate {(loan.interestRate * 100).toFixed(1)}%</span>
              {loan.collateral ? (
                <span>Pledges {new Money(loan.collateral).format()}</span>
              ) : null}
            </>
          }
          actions={
            <>
              <Badge
                variant={loan.overdue ? 'red' : 'amber'}
                className="capitalize"
              >
                {loan.overdue ? 'overdue' : loan.status}
              </Badge>
              {loan.overdue && !paymentPossible(loan, balance.amount) && (
                <HostOnly>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => onDefault(loan)}
                    data-testid={`loan-default-${loan.id}`}
                  >
                    Default…
                  </Button>
                </HostOnly>
              )}
            </>
          }
        >
          {loan.overdue && paymentPossible(loan, balance.amount) && (
            <p className="text-text-theme-secondary text-xs">
              {paymentPossible(loan, balance.amount)}
            </p>
          )}
        </CampaignRow>
      ))}
    </ul>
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
  /** What lenders ask; absent while loans have no limits. */
  readonly loanLimits?: ILoanLimits;
  readonly onTakeLoan: (params: ITakeLoanParams) => void;
  /** Asked for on an overdue loan. */
  readonly onDefault: (loan: ICampaignLoan) => void;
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
  loanLimits,
  onTakeLoan,
  onDefault,
}: FinancesPanelProps): React.ReactElement {
  return (
    <div className="space-y-4" data-testid="finances-panel">
      <BalanceSummary balance={balance} dailyCost={dailyCost} />

      <section className="space-y-2">
        <h2 className="text-text-theme-primary text-base font-semibold">
          Outstanding Loans
        </h2>
        <OutstandingLoans
          loans={activeLoans}
          balance={balance}
          canBorrow={loanRate !== null}
          onDefault={onDefault}
        />
      </section>

      {loanRate === null ? null : (
        <HostOnly to="take a loan">
          <TakeLoanForm
            defaultRate={loanRate}
            limits={loanLimits}
            onTakeLoan={onTakeLoan}
          />
        </HostOnly>
      )}

      <FinanceSummarySection
        balance={balance}
        transactions={transactions}
        currentDate={currentDate}
      />

      <FinanceLedgerSection
        balance={balance}
        transactions={transactions}
        currentDate={currentDate}
      />
    </div>
  );
}
