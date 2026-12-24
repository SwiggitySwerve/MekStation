import { createLoan } from '@/lib/finances/loanService';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { Money } from '@/types/campaign/Money';

import { useCampaignRosterStore } from '../../__tests__/campaignDayStores.test-helpers';
import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

// No 2d6 roll reaches this, even after a pilot's bonuses: everybody checked leaves.
const EVERYONE_LEAVES = { turnoverFixedTargetNumber: 30 };

describe('turnover on the first of the month', () => {
  beforeEach(() =>
    resetCampaignDays([makeRosterPilot('p1'), makeRosterPilot('p2')]),
  );

  it('loses and pays nobody when turnover is off', () => {
    const { campaign } = playDay(
      createCampaign('Casual Co.', 'mercenary', {
        ...EVERYONE_LEAVES,
        useTurnover: false,
      }),
      '3025-02-01T00:00:00Z',
    );
    expect(
      useCampaignRosterStore.getState().pilots.map((pilot) => pilot.status),
    ).toEqual([CampaignPilotStatus.Active, CampaignPilotStatus.Active]);
    expect(
      campaign.finances.transactions.filter((tx) =>
        tx.id.startsWith('turnover-payout-'),
      ),
    ).toEqual([]);
  });

  it('still checks everyone when turnover is on', () => {
    const { events } = playDay(
      createCampaign('Standard Co.', 'mercenary', EVERYONE_LEAVES),
      '3025-02-01T00:00:00Z',
    );
    expect(
      events.filter((event) => event.type === 'turnover_departure'),
    ).toHaveLength(2);
  });

  it('keeps the company loans when a departure is settled', () => {
    const start = '3025-02-01T00:00:00Z';
    const loans = [createLoan(new Money(50_000), 0.05, 12, new Date(start))];
    const base = createCampaign('Indebted Co.', 'mercenary', EVERYONE_LEAVES);
    const { campaign, events } = playDay(
      { ...base, finances: { ...base.finances, loans } },
      start,
    );
    expect(events.some((event) => event.type === 'turnover_departure')).toBe(
      true,
    );
    expect(campaign.finances.loans).toEqual(loans);
  });
});
