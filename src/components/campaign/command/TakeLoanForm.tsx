import React, { useState } from 'react';

import type { ITakeLoanParams } from '@/stores/campaign/loanActions';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Input } from '@/components/ui';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  type ILoanLimits,
  loanRefusal,
} from '@/lib/campaign/finances/loanLimits';
import { computeDailyRepayment } from '@/types/campaign/CampaignLoan';
import { formatCBills, Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

interface TakeLoanFormProps {
  /** The interest rate, in percent, the form starts with. */
  readonly defaultRate: number;
  /** What the lenders ask; absent while loans have no limits. */
  readonly limits?: ILoanLimits;
  readonly onTakeLoan: (params: ITakeLoanParams) => void;
}

/** What the lenders ask of this company, and the most they give at this interest. */
function LenderTerms({
  limits,
  interest,
}: {
  readonly limits: ILoanLimits;
  /** In percent. */
  readonly interest: number;
}): React.ReactElement {
  const { experience, lowestInterest, longestYears, owned, pledged } = limits;
  const asked = Math.max(interest, lowestInterest);
  const terms = `at least ${lowestInterest}% interest, up to ${plural(longestYears, 'year')}`;
  return (
    <div className="text-text-theme-secondary space-y-1 text-xs">
      <p data-testid="loan-terms">
        {experience
          ? `${experience} company: ${terms}.`
          : `Nobody on the payroll whose experience counts, so lenders ask the most: ${terms}.`}
      </p>
      <p data-testid="loan-most">
        At {asked}% interest you can borrow up to{' '}
        {formatCBills(limits.mostAt(asked))}: a loan pledges{' '}
        {limits.securityAt(asked)}% of its size, and your units and parts would
        sell for {formatCBills(owned)}
        {pledged > 0
          ? `, of which ${formatCBills(pledged)} are pledged already`
          : ''}
        .
      </p>
    </div>
  );
}

/**
 * The take-loan form — principal, interest rate, and term inputs with a
 * live daily-repayment preview computed from the same `computeDailyRepayment`
 * the loan record uses (design D4).
 */
export function TakeLoanForm({
  defaultRate,
  limits,
  onTakeLoan,
}: TakeLoanFormProps): React.ReactElement {
  const startRate = Math.max(defaultRate, limits?.lowestInterest ?? 0);
  const [principal, setPrincipal] = useState(
    String(Math.min(1_000_000, limits?.mostAt(startRate) ?? Infinity)),
  );
  const [interestPercent, setInterestPercent] = useState(String(startRate));
  const [termDays, setTermDays] = useState('365');
  const [withoutLimits, setWithoutLimits] = useState(false);

  const principalNum = Number(principal) || 0;
  const rateNum = (Number(interestPercent) || 0) / 100;
  const termNum = Number(termDays) || 0;

  // Live preview of the fixed daily repayment (design D4 math).
  const previewDaily =
    principalNum > 0 && termNum > 0
      ? computeDailyRepayment(principalNum, rateNum, termNum)
      : 0;

  const loan = {
    principal: principalNum,
    interestRate: rateNum,
    termDays: termNum,
  };
  const why =
    principalNum > 0 && rateNum >= 0 && termNum > 0
      ? limits && !withoutLimits
        ? loanRefusal(limits, loan)
        : undefined
      : 'Enter a principal and a term above zero.';

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (why) return;
    onTakeLoan({ ...loan, ...(limits && withoutLimits && { withoutLimits }) });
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

        {limits ? (
          <>
            <LenderTerms
              limits={limits}
              interest={Number(interestPercent) || 0}
            />
            <Checkbox
              label="Book Without Limits"
              description="A game master's correction: the lenders are not asked and nothing is pledged."
              checked={withoutLimits}
              onChange={setWithoutLimits}
              data-testid="loan-without-limits"
            />
          </>
        ) : null}
        {why ? (
          <p id="loan-why" className="text-text-theme-secondary text-xs">
            {why}
          </p>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          aria-describedby={why ? 'loan-why' : undefined}
          disabled={why !== undefined}
          data-testid="loan-submit"
        >
          Take Loan
        </Button>
      </form>
    </CampaignPanel>
  );
}
