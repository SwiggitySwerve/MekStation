import type { ICampaign } from '@/types/campaign/Campaign';

import { assertLedgerReconciles } from '@/lib/campaign/fastForward/invariants/ledger';
import { createLoan } from '@/lib/finances/loanService';
import { createCampaign } from '@/types/campaign/Campaign';
import { ALL_PRESETS } from '@/types/campaign/CampaignPreset';
import { Money } from '@/types/campaign/Money';

import { playDay, resetCampaignDays } from './campaignDays.test-helpers';

const COLLAPSE = '3132-08-09T00:00:00Z';

function campaignWith(balance: number, simulateGrayMonday = true): ICampaign {
  return {
    ...createCampaign('Gray Co.', 'mercenary', {
      useRandomEvents: true,
      simulateGrayMonday,
    }),
    finances: { transactions: [], balance: new Money(balance) },
  };
}

const historical = (campaign: ICampaign, date: string) => {
  const day = playDay(campaign, date);
  return {
    ...day,
    text: day.events
      .filter((event) => event.type === 'random_event_historical')
      .map((event) => event.description)
      .join('\n'),
  };
};

describe('Gray Monday', () => {
  beforeEach(() => resetCampaignDays());

  it('takes the 99% it reports and records it in the ledger', () => {
    const before = campaignWith(1_000_000);
    const { campaign, text } = historical(before, COLLAPSE);
    expect(text).toContain('99% of your balance has been debited');
    expect(campaign.finances.balance.amount).toBe(10_000);
    expect(campaign.finances.transactions).toHaveLength(1);
    assertLedgerReconciles(
      before.finances.balance,
      campaign.finances.transactions,
      campaign.finances.balance,
    );
  });

  it('leaves the company its loans', () => {
    const before = campaignWith(1_000_000);
    const loans = [
      createLoan(new Money(50_000), 0.05, 12, new Date('3132-08-01T00:00:00Z')),
    ];
    const { campaign } = historical(
      { ...before, finances: { ...before.finances, loans } },
      COLLAPSE,
    );
    expect(campaign.finances.loans).toEqual(loans);
  });

  it.each([0, -5_000])(
    'takes nothing from a balance of %d and does not say it did',
    (balance) => {
      const { campaign, text } = historical(campaignWith(balance), COLLAPSE);
      expect(campaign.finances.balance.amount).toBe(balance);
      expect(campaign.finances.transactions).toEqual([]);
      expect(text).not.toContain('99%');
    },
  );

  it('does not claim that contract payments stop, because they do not', () => {
    const { text } = historical(campaignWith(1_000), '3132-08-10T00:00:00Z');
    expect(text).toContain('Employer');
    expect(text).not.toMatch(/suspended/i);
  });

  it('is off in every preset and does nothing while off', () => {
    for (const preset of ALL_PRESETS)
      expect(preset.overrides.simulateGrayMonday ?? false).toBe(false);
    const { campaign } = historical(campaignWith(1_000_000, false), COLLAPSE);
    expect(campaign.finances.balance.amount).toBe(1_000_000);
  });
});
