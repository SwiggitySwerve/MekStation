/**
 * The server pauses a co-op session, and its running battle, when the game
 * master's last connection closes. Every campaign page therefore holds one:
 * the co-op surface opens it where it is shown, the page frame elsewhere. In
 * the same way the frame tells a guest that the host ended their access.
 */
import { act, render, screen } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import {
  _resetEndedCoopSessionsForTest,
  setCoopAccessEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { createCampaign } from '@/types/campaign/Campaign';

import { CampaignPageFrame } from '../campaignPageShell';

const mockConnect = jest.fn();
const mockClose = jest.fn();
let mockHosts: boolean;

jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => ({
  getActiveCampaignSyncTransport: () => null,
  connectStoredCampaignSyncTransport: (options: unknown) => {
    mockConnect(options);
    return { close: mockClose, onFrame: () => () => undefined };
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

it.each([
  ['without the co-op surface', undefined, 1],
  ['with it, which says so itself', 'finances', 0],
] as const)(
  'an ended access is said once on a page %s, until it is given back',
  (_, coopRouteId, times) => {
    _resetEndedCoopSessionsForTest();
    mockHosts = false;
    render(
      <CampaignPageFrame
        campaign={{
          ...campaign,
          coopSession: { mode: 'guest', roomCode: 'ABC234', matchId: 'match' },
        }}
        title="Page"
        subtitle=""
        currentPage="gm-ledger"
        breadcrumbs={[]}
        coopRouteId={coopRouteId}
      >
        body
      </CampaignPageFrame>,
    );
    const said = () => screen.queryAllByText(/host ended your access/i);
    expect(said()).toHaveLength(0);
    act(() => setCoopAccessEnded('match', true));
    expect(said()).toHaveLength(times);
    act(() => setCoopAccessEnded('match', false));
    expect(said()).toHaveLength(0);
  },
);
