/**
 * Loan Repayment via the Daily-Cost Pipeline — integration test
 *
 * Covers the scenarios "Loan repayment flows
 * through the daily-cost pipeline": an active loan's `dailyRepayment` is
 * summed into the daily cost debited by `processDailyCosts`, the loan's
 * `remainingBalance` decreases accordingly, and the loan settles to
 * `repaid` once its balance is exhausted (design D4).
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { processDailyCosts } from '@/lib/campaign/dailyCostsProcessing';
import { createCampaign } from '@/types/campaign/Campaign';
import { createCampaignLoan } from '@/types/campaign/CampaignLoan';
import { Money } from '@/types/campaign/Money';

import { useCampaignRosterStore } from './campaignDayStores.test-helpers';

/** A campaign with no personnel or units — isolates loan repayment. */
function loanOnlyCampaign(): ICampaignWithCommand {
  const base = createCampaign('Loan Test', 'mercenary', {
    payForSalaries: false,
    payForMaintenance: false,
  });
  const loan = createCampaignLoan({
    id: 'loan-1',
    principal: 100_000,
    interestRate: 0.0, // zero interest keeps the arithmetic exact
    termDays: 10,
    takenOnDate: '3025-01-01T00:00:00.000Z',
  });
  return {
    ...base,
    finances: { balance: new Money(1_000_000), transactions: [] },
    loans: [loan],
  };
}

describe('loan repayment via the daily-cost pipeline', () => {
  beforeEach(() => {
    useCampaignRosterStore.setState({
      campaignId: null,
      units: [],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });
  });

  it('debits the loan dailyRepayment from the balance', () => {
    const campaign = loanOnlyCampaign();
    const result = processDailyCosts(
      campaign,
      useCampaignRosterStore.getState().pilots,
    );

    // 100,000 over 10 days at 0% = 10,000 per day.
    expect(result.costs.loanRepayment.amount).toBeCloseTo(10_000);
    expect(result.finances.balance.amount).toBeCloseTo(1_000_000 - 10_000);
  });

  it('includes loan repayment in the total daily cost', () => {
    const campaign = loanOnlyCampaign();
    const result = processDailyCosts(
      campaign,
      useCampaignRosterStore.getState().pilots,
    );
    expect(result.costs.total.amount).toBeCloseTo(10_000);
  });

  it('decreases the loan remainingBalance by one instalment', () => {
    const campaign = loanOnlyCampaign();
    const result = processDailyCosts(
      campaign,
      useCampaignRosterStore.getState().pilots,
    );
    const loan = result.loans[0];
    expect(loan.remainingBalance).toBeCloseTo(90_000);
    expect(loan.status).toBe('active');
  });

  it('settles the loan to repaid once the balance is exhausted', () => {
    let campaign: ICampaign = loanOnlyCampaign();

    // Advance ten days — the 10-day, 100k loan repays fully.
    for (let day = 0; day < 10; day++) {
      const result = processDailyCosts(
        campaign,
        useCampaignRosterStore.getState().pilots,
      );
      campaign = {
        ...campaign,
        finances: result.finances,
        loans: result.loans,
      } as ICampaign;
    }

    const loan = (campaign as ICampaignWithCommand).loans?.[0];
    expect(loan?.status).toBe('repaid');
    expect(loan?.remainingBalance).toBe(0);
  });

  it('stops debiting once the loan is repaid', () => {
    let campaign: ICampaign = loanOnlyCampaign();

    // Run the loan to completion.
    for (let day = 0; day < 10; day++) {
      const result = processDailyCosts(
        campaign,
        useCampaignRosterStore.getState().pilots,
      );
      campaign = {
        ...campaign,
        finances: result.finances,
        loans: result.loans,
      } as ICampaign;
    }
    const balanceAfterRepayment = campaign.finances.balance.amount;

    // One more day — a repaid loan contributes nothing further.
    const extra = processDailyCosts(
      campaign,
      useCampaignRosterStore.getState().pilots,
    );
    expect(extra.costs.loanRepayment.amount).toBe(0);
    expect(extra.finances.balance.amount).toBeCloseTo(balanceAfterRepayment);
  });

  it.each([
    ['a new loan', {}, 7],
    // Saved before instalments were whole: 14,285.71 a day.
    ['an older loan', { dailyRepayment: 100_000 / 7 }, 7],
  ])('repays %s in whole C-bills, exactly what is owed', (_, saved, days) => {
    const loan = createCampaignLoan({
      id: 'loan-7',
      principal: 100_000,
      interestRate: 0,
      termDays: 7,
      takenOnDate: '3025-01-01T00:00:00.000Z',
    });
    let campaign: ICampaignWithCommand = {
      ...loanOnlyCampaign(),
      loans: [{ ...loan, ...saved }],
    };
    for (let day = 0; day < days + 1; day++) {
      const { finances, loans } = processDailyCosts(campaign, []);
      campaign = { ...campaign, finances, loans };
    }
    const paid = campaign.finances.transactions.map((tx) => tx.amount.amount);
    expect(paid.every(Number.isInteger)).toBe(true);
    expect(paid.reduce((sum, one) => sum + one, 0)).toBe(100_000);
    expect(campaign.loans?.[0].status).toBe('repaid');
  });
});
