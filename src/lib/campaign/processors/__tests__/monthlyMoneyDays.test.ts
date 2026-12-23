import type { ICampaign } from '@/types/campaign/Campaign';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { createCampaign } from '@/types/campaign/Campaign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

const START = 3_000_000;

function taxedCampaign(): ICampaign {
  const campaign = createCampaign('Full Co.', 'mercenary', {
    useTaxes: true,
    taxRate: 10,
    useRoleBasedSalaries: true,
    startingFunds: START,
  });
  return {
    ...campaign,
    finances: { transactions: [], balance: new Money(START) },
  };
}

function move(
  campaign: ICampaign,
  type: TransactionType,
  amount: number,
): ICampaign {
  return {
    ...campaign,
    finances: recordTransaction(campaign.finances, {
      id: `move-${campaign.finances.transactions.length}`,
      type,
      amount: new Money(amount),
      date: campaign.currentDate,
      description: 'test',
    }),
  };
}

const firstOf = (month: number) =>
  `3025-${String(month).padStart(2, '0')}-01T00:00:00Z`;

function taxesPaid(campaign: ICampaign): number[] {
  return campaign.finances.transactions
    .filter((tx) => tx.type === TransactionType.Tax)
    .map((tx) => tx.amount.amount);
}

describe('monthly tax', () => {
  beforeEach(() => resetCampaignDays());

  it('taxes one profit once', () => {
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    for (const month of [1, 2, 3])
      campaign = playDay(campaign, firstOf(month)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000]);
    expect(campaign.finances.balance.amount).toBe(START + 900_000);
  });

  it('taxes only what was earned since', () => {
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    campaign = playDay(campaign, firstOf(1)).campaign;
    campaign = move(campaign, TransactionType.Income, 500_000);
    campaign = playDay(campaign, firstOf(2)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000, 50_000]);
  });

  it('does not tax a loss that was only earned back', () => {
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    campaign = playDay(campaign, firstOf(1)).campaign;
    campaign = move(campaign, TransactionType.Expense, 400_000);
    campaign = playDay(campaign, firstOf(2)).campaign;
    campaign = move(campaign, TransactionType.Income, 400_000);
    campaign = playDay(campaign, firstOf(3)).campaign;
    expect(taxesPaid(campaign)).toEqual([100_000]);
  });

  it('counts what an older save overpaid against later tax', () => {
    // The old rule took 100,000, 90,000 and 81,000 from one 1,000,000 profit.
    let campaign = move(taxedCampaign(), TransactionType.Income, 1_000_000);
    for (const amount of [100_000, 90_000, 81_000])
      campaign = move(campaign, TransactionType.Tax, amount);
    campaign = move(campaign, TransactionType.Income, 2_000_000);
    campaign = playDay(campaign, firstOf(4)).campaign;
    // 10% of 3,000,000 is 300,000, of which 271,000 is already paid.
    expect(taxesPaid(campaign)).toEqual([100_000, 90_000, 81_000, 29_000]);
  });
});

describe('food and housing', () => {
  it.each([
    [true, 1],
    [false, 0],
  ])('with the option %s charges %d time(s) a month', (option, charges) => {
    resetCampaignDays([makeRosterPilot('p1')]);
    const base = taxedCampaign();
    const { campaign } = playDay(
      { ...base, options: { ...base.options, useFoodAndHousing: option } },
      firstOf(2),
    );
    expect(
      campaign.finances.transactions.filter(
        (tx) => tx.type === TransactionType.FoodAndHousing,
      ),
    ).toHaveLength(charges);
  });
});
