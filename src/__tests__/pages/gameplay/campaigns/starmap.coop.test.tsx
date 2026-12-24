/**
 * The Starmap on a co-op campaign opens the host's session, so a jump approved
 * there goes to the host instead of being saved directly.
 */
import { act, render } from '@testing-library/react';
import React from 'react';

import type {
  ICampaignSyncWebSocket,
  IConnectStoredCampaignSyncOptions,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  _resetCampaignSyncTransportsForTest,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import CampaignStarmapPage from '@/pages/gameplay/campaigns/[id]/starmap';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

const MATCH_ID = 'match-starmap';
const campaignStore = useCampaignStore;

jest.mock('@/components/campaign/StarmapDisplay', () => ({
  StarmapDisplay: () => null,
}));

jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransport',
  );
  return {
    ...actual,
    connectStoredCampaignSyncTransport: (
      options: IConnectStoredCampaignSyncOptions,
    ) =>
      actual.connectStoredCampaignSyncTransport({
        ...options,
        socketFactory: (): ICampaignSyncWebSocket => ({
          readyState: 1,
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
          send: () => undefined,
          close: () => undefined,
        }),
      }),
  };
});

jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => ({
  ...jest.requireActual('@/lib/campaign/coop/coopRuntimeSession'),
  openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
  subscribeCoopPendingProposals: jest.fn(() => () => undefined),
}));

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  ...jest.requireActual('@/pages-modules/gameplay/campaigns/campaignPageShell'),
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return {
      campaign: store.getState().campaign,
      store,
      breadcrumbs: [],
      isClient: true,
      isLoadingCampaign: false,
    };
  },
}));

async function openStarmap(
  coopSession: ICampaign['coopSession'],
): Promise<void> {
  const campaign: ICampaign = {
    ...createCampaign('Starmap Co.', 'mercenary'),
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
    render(<CampaignStarmapPage />);
  });
}

describe('Starmap on a co-op campaign', () => {
  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
    resetCampaignStore();
  });

  it("connects the host's session", async () => {
    rememberHostedCoopMatch(MATCH_ID, 'pid_host');
    await openStarmap(createHostCoopSession('ABC234', MATCH_ID));
    expect(getActiveCampaignSyncTransport(MATCH_ID)?.role).toBe('host');
  });

  it('connects nothing for a campaign played alone', async () => {
    await openStarmap(undefined);
    expect(getActiveCampaignSyncTransport(MATCH_ID)).toBeNull();
  });
});
