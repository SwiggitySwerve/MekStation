/**
 * The server pauses a co-op session, and its running battle, when the game
 * master's last connection closes. Every campaign page therefore holds one:
 * the co-op surface opens it where it is shown, the page frame elsewhere.
 */
import { render } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { createCampaign } from '@/types/campaign/Campaign';

import { CampaignPageFrame } from '../campaignPageShell';

const mockConnect = jest.fn();
const mockClose = jest.fn();
let mockHosts: boolean;

jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => ({
  getActiveCampaignSyncTransport: () => null,
  connectStoredCampaignSyncTransport: (options: unknown) => {
    mockConnect(options);
    return { close: mockClose };
  },
}));
jest.mock('@/lib/campaign/hooks/useHostsCoopSession', () => ({
  useHostsCoopSession: () => mockHosts,
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => null,
}));
jest.mock('@/components/campaign/CampaignAvailabilityFooter', () => ({
  CampaignAvailabilityFooter: () => null,
}));
jest.mock(
  '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected',
  () => ({ CampaignCoopRouteSurfaceConnected: () => null }),
);

const campaign: ICampaign = {
  ...createCampaign('Frame Co.', 'mercenary'),
  id: 'camp',
  coopSession: { mode: 'host', roomCode: 'ABC234', matchId: 'match' },
};

beforeEach(() => {
  mockConnect.mockReset();
  mockClose.mockReset();
});

it.each([
  ['the game master on a page without the co-op surface', true, false, 1],
  ['the game master on a page with it', true, true, 0],
  ['anybody else', false, false, 0],
])('%s', (_, hosts, surface, times) => {
  mockHosts = hosts;
  const { unmount } = render(
    <CampaignPageFrame
      campaign={campaign}
      title="Page"
      subtitle=""
      currentPage="gm-ledger"
      breadcrumbs={[]}
      coopRouteId={surface ? 'finances' : undefined}
    >
      body
    </CampaignPageFrame>,
  );
  expect(mockConnect.mock.calls).toEqual(
    times
      ? [[{ expectedCampaignId: 'camp', matchId: 'match', role: 'host' }]]
      : [],
  );
  unmount();
  expect(mockClose).toHaveBeenCalledTimes(times);
});
