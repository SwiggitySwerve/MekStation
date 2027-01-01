/**
 * The game master's queue after a lost connection: the server sends every
 * proposal that still waits, so one that is not among them was decided.
 */

import { act, cleanup, render, screen } from '@testing-library/react';

import { _resetCampaignSyncTransportsForTest } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

import { CampaignCoopRouteSurfaceConnected } from '../CampaignCoopRouteSurfaceConnected';
import {
  mockCampaignSocket,
  type IMockCampaignSocket,
} from './coopSurfaceSocket.test-helpers';
import { pendingProposal } from './pendingProposal.test-helpers';

// The page's own runtime session is not the server this case talks to.
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => ({
  ...jest.requireActual('@/lib/campaign/coop/coopRuntimeSession'),
  openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
  subscribeCoopPendingProposals: jest.fn(() => () => undefined),
}));

const MATCH_ID = 'match-lost-decision';
const START = '3025-01-01T00:00:00.000Z';
let sockets: IMockCampaignSocket[];
const realWebSocket = globalThis.WebSocket;
const realFetch = globalThis.fetch;

beforeEach(() => {
  jest.useFakeTimers();
  sockets = [];
  // Nothing else that the dashboard reads matters here.
  globalThis.fetch = jest.fn(async () => {
    throw new TypeError('offline');
  });
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: function Socket() {
      const socket = mockCampaignSocket();
      sockets.push(socket);
      return socket;
    },
  });
  rememberHostedCoopMatch(MATCH_ID, 'host-player');
  storeCoopCampaignToken({
    matchId: MATCH_ID,
    playerId: 'host-player',
    wireToken: 'token',
    displayName: 'GM',
  });
});
afterEach(() => {
  cleanup();
  _resetCampaignSyncTransportsForTest();
  globalThis.fetch = realFetch;
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: realWebSocket,
  });
  jest.useRealTimers();
});

const latest = () => sockets[sockets.length - 1];
const say = (id: string) =>
  latest().inject({
    kind: 'CampaignProposal',
    matchId: MATCH_ID,
    ts: START,
    proposal: pendingProposal(id),
  });

it('drops a proposal that was decided while the connection was lost', async () => {
  render(
    <CampaignCoopRouteSurfaceConnected
      campaign={{
        ...createCampaign('GM Campaign', 'mercenary'),
        id: 'campaign-1',
        campaignStartDate: new Date(START),
        currentDate: new Date(START),
        coopSession: createHostCoopSession('ABC234', MATCH_ID),
      }}
      routeId="dashboard"
      dashboardMount
    />,
  );
  await act(async () => undefined);
  expect(sockets).toHaveLength(1);
  await act(async () => {
    latest().onopen?.({});
    say('decided');
    say('open');
  });
  expect(screen.getByTestId('pending-proposal-decided')).toBeInTheDocument();

  await act(async () => {
    latest().close();
    await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
  });
  expect(sockets).toHaveLength(2);
  await act(async () => {
    latest().onopen?.({});
    say('open');
  });
  expect(screen.queryByTestId('pending-proposal-decided')).toBeNull();
  expect(screen.getByTestId('pending-proposal-open')).toBeInTheDocument();
});
