/**
 * Host controls of a co-op campaign go to the browser that hosts it.
 *
 * On a shared server every profile that opens the campaign is served the
 * host's record, `coopSession.mode: 'host'` included. The GM Ledger link,
 * End Session, the host review surface and the GM Ledger page opened by its
 * address must not follow that record alone, and the real host must keep
 * them before the server has answered and when it cannot be reached.
 *
 * Lives under src/__tests__/pages/ so Next does not treat the spec as a route.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { CampaignCoopRouteSurface } from '@/components/campaign/coop/CampaignCoopRouteSurface';
import { CoopSessionControls } from '@/components/campaign/coop/CoopSessionControls';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { createCoopCampaignMatch } from '@/lib/campaign/coop/createCoopCampaignMatch';
import GmLedgerPage from '@/pages/gameplay/campaigns/[id]/gm-ledger';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

let mockCampaign: ICampaign;

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => ({ campaign: mockCampaign }),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: () => mockCampaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

function hostRecord(matchId: string): ICampaign {
  return {
    ...createCampaign('Grey Company', 'mercenary'),
    coopSession: createHostCoopSession('ABCDEF', matchId),
  };
}

function signIn(matchId: string, playerId: string): void {
  storeCoopCampaignToken({
    matchId,
    playerId,
    wireToken: `wire-${playerId}`,
    displayName: playerId,
  });
}

/** Start the session from this browser, as the dashboard button does. */
async function startHosting(matchId: string): Promise<void> {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ matchId, roomCode: 'ABCDEF' }),
  })) as unknown as typeof fetch;
  await createCoopCampaignMatch(hostRecord(matchId), [], {
    wireToken: 'wire-pid_host',
    displayName: 'Host',
    token: { playerId: 'pid_host' },
  });
  signIn(matchId, 'pid_host');
}

/** The server's answer to "who hosts this match". */
function answer(status: number, hostPlayerId?: string): void {
  global.fetch = jest.fn(async () => ({
    ok: status === 200,
    status,
    json: async () => ({ meta: { hostPlayerId } }),
  })) as unknown as typeof fetch;
}

async function openEverything(campaign: ICampaign): Promise<void> {
  mockCampaign = campaign;
  render(
    <>
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="dashboard"
        coopSession={campaign.coopSession}
      />
      <CampaignCoopRouteSurface
        campaign={campaign}
        routeId="dashboard"
        dashboardMount
      />
      <CoopSessionControls coopSession={campaign.coopSession} />
      <GmLedgerPage />
    </>,
  );
  // Let any question to the server be answered.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
}

function hostControls(): boolean[] {
  return [
    screen.queryByRole('link', { name: 'GM Ledger', hidden: true }),
    screen.queryByRole('button', { name: 'End Session' }),
    screen.queryByTestId('host-gm-review-surface'),
    screen.queryByTestId('gm-ledger-control-plane'),
  ].map((element) => element !== null);
}

const ALL = [true, true, true, true];
const NONE = [false, false, false, false];

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

it('shows no host control to a profile with no sign-in', async () => {
  answer(200, 'pid_host');
  await openEverything(hostRecord('match-stranger'));

  expect(hostControls()).toEqual(NONE);
  expect(screen.getByTestId('gm-ledger-player-only-view')).toBeInTheDocument();
});

it.each([
  ['is told of another host', 200],
  ['is not in the match', 404],
])('takes the host controls from a sign-in that %s', async (_, status) => {
  signIn(`match-${status}`, 'pid_guest');
  answer(status, 'pid_host');
  await openEverything(hostRecord(`match-${status}`));

  expect(hostControls()).toEqual(NONE);
});

it('gives the host every control before the server has answered', async () => {
  await startHosting('match-slow');
  global.fetch = jest.fn(() => new Promise<Response>(() => undefined));
  await openEverything(hostRecord('match-slow'));

  expect(hostControls()).toEqual(ALL);
});

it('keeps the host controls when the server cannot be reached', async () => {
  await startHosting('match-offline');
  global.fetch = jest.fn(async () => {
    throw new TypeError('Failed to fetch');
  });
  await openEverything(hostRecord('match-offline'));

  expect(hostControls()).toEqual(ALL);
});

it('keeps them for a confirmed host whose sign-in is gone', async () => {
  signIn('match-lapsed', 'pid_host');
  answer(200, 'pid_host');
  await openEverything(hostRecord('match-lapsed'));
  expect(hostControls()).toEqual(ALL);
  cleanup();

  // A new tab: the sign-in was for the old one.
  window.sessionStorage.clear();
  await openEverything(hostRecord('match-lapsed'));

  expect(hostControls()).toEqual(ALL);
});
