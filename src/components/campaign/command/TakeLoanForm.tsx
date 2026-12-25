import React, { useState } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Input } from '@/components/ui';
import { computeDailyRepayment } from '@/types/campaign/CampaignLoan';
import { Money } from '@/types/campaign/Money';

interface TakeLoanFormProps {
  /** The interest rate, in percent, the form starts with. */
  readonly defaultRate: number;
  /** Take-loan callback — invoked with principal, rate, and term. */
  readonly onTakeLoan: (params: {
    principal: number;
    interestRate: number;
    termDays: number;
  }) => void;
}

/**
 * The take-loan form — principal, interest rate, and term inputs with a
 * live daily-repayment preview computed from the same `computeDailyRepayment`
 * the loan record uses (design D4).
 */
export function TakeLoanForm({
  defaultRate,
  onTakeLoan,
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
          disabled={!isValid}
          data-testid="loan-submit"
        >
          Take Loan
        </Button>
      </form>
    </CampaignPanel>
  );
}
