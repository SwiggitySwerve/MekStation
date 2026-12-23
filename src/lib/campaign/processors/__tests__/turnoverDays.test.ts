import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

// A target number no 2d6 roll reaches: every checked pilot leaves.
const EVERYONE_LEAVES = { turnoverFixedTargetNumber: 15 };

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
});
