/**
 * The Repair Bay on a co-op campaign opens the host's session, so a repair
 * order changed there reaches the host's table.
 */
import { act, render } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import {
  _resetCampaignSyncTransportsForTest,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import CampaignRepairBayPage from '@/pages/gameplay/campaigns/[id]/repair-bay';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

const MATCH_ID = 'match-repair-bay';
const campaignStore = useCampaignStore;

jest.mock('@/lib/campaign/coop/campaignSyncTransport', () =>
  jest
    .requireActual<typeof import('./coopCampaign.test-support')>(
      './coopCampaign.test-support',
    )
    .openSocketTransportModule(),
);

jest.mock('@/lib/campaign/coop/coopRuntimeSession', () =>
  jest
    .requireActual<typeof import('./coopCampaign.test-support')>(
      './coopCampaign.test-support',
    )
    .idleCoopRuntimeModule(),
);

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  ...jest.requireActual('@/pages-modules/gameplay/campaigns/campaignPageShell'),
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return {
      campaign: store.getState().campaign,
      store,
      query: {},
      breadcrumbs: [],
      isClient: true,
      isLoadingCampaign: false,
    };
  },
}));

async function openRepairBay(
  coopSession: ICampaign['coopSession'],
): Promise<void> {
  const campaign: ICampaign = {
    ...createCampaign('Repair Co.', 'mercenary'),
    coopSession,
  };
  campaignStore().setState({ campaign });
  storeCoopCampaignToken({
    matchId: MATCH_ID,
    playerId: 'pid_host',
    wireToken: 'wire-token',
    displayName: 'Host',
  });
  await act(async () => {
    render(<CampaignRepairBayPage />);
  });
}

describe('Repair Bay on a co-op campaign', () => {
  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
    resetCampaignStore();
  });

  it("connects the host's session", async () => {
    rememberHostedCoopMatch(MATCH_ID, 'pid_host');
    await openRepairBay(createHostCoopSession('ABC234', MATCH_ID));
    expect(getActiveCampaignSyncTransport(MATCH_ID)?.role).toBe('host');
  });
});
