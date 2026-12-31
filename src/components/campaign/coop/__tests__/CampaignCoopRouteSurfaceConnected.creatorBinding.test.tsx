/**
 * Creator binding for `CampaignCoopRouteSurfaceConnected` (P2CG1G2, CF9).
 *
 * Both surface creators bind `expectedCampaignId` to the mounted campaign,
 * whose id differs from the match id. A stored transport bound to another
 * campaign on the same match is never adopted (CF-H16), and a bound host
 * against a legacy server keeps one healthy socket across a remount
 * (CF-H6). A guest whose access the host ended reads that until the server
 * serves them again. Connections are real transports over in-file sockets.
 */

import { act, cleanup, render, screen } from '@testing-library/react';

import type {
  ICampaignSyncTransport,
  IConnectStoredCampaignSyncOptions,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { QUIET_WINDOW_MS } from '@/components/campaign/coop/useCampaignQuietWatch';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { openCoopRuntimeSession } from '@/lib/campaign/coop/coopRuntimeSession';
import { _resetEndedCoopSessionsForTest } from '@/lib/campaign/coop/coopSessionEnded';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { CampaignCoopRouteSurfaceConnected } from '../CampaignCoopRouteSurfaceConnected';
import {
  mockCampaignSocket,
  type IMockCampaignSocket,
} from './coopSurfaceSocket.test-helpers';

const mockSockets: IMockCampaignSocket[] = [];

function mockSocket(): IMockCampaignSocket {
  const socket = mockCampaignSocket(MATCH_ID);
  mockSockets.push(socket);
  return socket;
}

// Only the stored connect is wrapped, to record its input and hand the real
// transport an in-file socket; the registry, the campaignId mismatch rule
// and every frame decoder stay real.
jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransport',
  );
  return {
    ...actual,
    connectStoredCampaignSyncTransport: jest.fn(
      (options: IConnectStoredCampaignSyncOptions) =>
        actual.connectStoredCampaignSyncTransport({
          ...options,
          socketFactory: () => {
            const socket = mockSocket();
            Promise.resolve().then(() => socket.onopen?.({}));
            return socket;
          },
        }),
    ),
  };
});

jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => {
  const actual = jest.requireActual('@/lib/campaign/coop/coopRuntimeSession');
  return {
    ...actual,
    openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
    subscribeCoopPendingProposals: jest.fn(() => () => undefined),
  };
});

// useCampaignStore returns the module-scoped StoreApi; it is not a React
// hook, so the helpers below read it through a non-hook name.
const campaignStoreApi = useCampaignStore;

const connectSpy = connectStoredCampaignSyncTransport as unknown as jest.Mock<
  ICampaignSyncTransport | null,
  [IConnectStoredCampaignSyncOptions]
>;

const MATCH_ID = 'match-bind-3';
const CAMPAIGN_ID = 'campaign-bind-7';
const ROOM_CODE = 'ABC234';
const TS = '3025-01-01T00:00:00.000Z';

function campaignFor(
  role: 'host' | 'guest',
  matchId: string = MATCH_ID,
): ICampaign {
  return {
    ...createCampaign('Bound Campaign', 'mercenary'),
    id: CAMPAIGN_ID,
    coopSession:
      role === 'host'
        ? createHostCoopSession(ROOM_CODE, matchId)
        : createGuestCoopSession(matchId, ROOM_CODE),
  };
}

function storeToken(playerId: string, matchId: string = MATCH_ID): void {
  storeCoopCampaignToken({
    matchId,
    playerId,
    wireToken: 'wire-token',
    displayName: playerId,
  });
}

function mount(
  role: 'host' | 'guest',
  dashboardMount = false,
  matchId: string = MATCH_ID,
  routeId: 'dashboard' | 'finances' = 'dashboard',
) {
  const campaign = campaignFor(role, matchId);
  campaignStoreApi().getState().switchCampaign(campaign);
  return render(
    <CampaignCoopRouteSurfaceConnected
      campaign={campaign}
      routeId={routeId}
      dashboardMount={dashboardMount}
    />,
  );
}

async function settled(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  });
}

/** A legacy (pre-receipt) campaign frame: no appliedView, numeric ACKs. */
function legacyFrame(
  sequence: number,
  type: 'CampaignSnapshotPublished' | 'CampaignDayAdvanced',
  balance = 0,
): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: TS,
    event: {
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: TS,
      authorPlayerId: 'host-player',
      type,
      scope: 'campaign',
      payload:
        type === 'CampaignSnapshotPublished'
          ? {
              matchId: MATCH_ID,
              revision: 0,
              state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance },
            }
          : { previousDay: 1, newDay: 2 },
    },
  } as IServerMessage;
}

describe('CampaignCoopRouteSurfaceConnected creator binding (P2CG1G2)', () => {
  beforeEach(() => {
    connectSpy.mockClear();
    mockSockets.length = 0;
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    window.localStorage.clear();
    rememberHostedCoopMatch(MATCH_ID, 'host-player');
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
  });

  it('tells the host whether the review is connected', async () => {
    const strip = () => screen.getByTestId('gm-lifecycle-state');
    const signedOut = mount('host', true);
    await settled();
    expect(strip()).toHaveTextContent(/not signed in as the host here/i);
    expect(strip()).toHaveAttribute('data-state', 'blocked');
    signedOut.unmount();

    storeToken('host-player');
    mount('host', true);
    await settled();
    expect(strip()).toHaveTextContent(
      'This window receives guest proposals and shared updates.',
    );

    act(() => mockSockets[0].close());
    expect(strip()).toHaveAttribute('data-state', 'reconnecting');
    expect(strip()).toHaveTextContent(/is being restored/i);

    act(() => getActiveCampaignSyncTransport(MATCH_ID)?.close());
    expect(strip()).toHaveTextContent(/no longer connected/i);
  });

  it('opens no host connection in a browser that does not host the session', async () => {
    window.localStorage.clear();
    jest.mocked(openCoopRuntimeSession).mockClear();
    mount('host');
    await settled();

    expect(connectSpy).not.toHaveBeenCalled();
    expect(openCoopRuntimeSession).not.toHaveBeenCalled();
  });

  it.each<['host' | 'guest', string]>([
    ['host', 'host-player'],
    ['guest', 'guest-player'],
  ])(
    'binds the %s creator to the mounted campaign, not the match',
    async (role, playerId) => {
      storeToken(playerId);
      mount(role);
      await settled();

      const calls = connectSpy.mock.calls.filter(([o]) => o.role === role);
      expect(calls.length).toBeGreaterThan(0);
      expect(CAMPAIGN_ID).not.toBe(MATCH_ID);
      calls.forEach(([options]) => {
        expect(options.expectedCampaignId).toBe(CAMPAIGN_ID);
      });
      expect(getActiveCampaignSyncTransport(MATCH_ID)?.campaignId).toBe(
        CAMPAIGN_ID,
      );
    },
  );

  it.each<'host' | 'guest'>(['host', 'guest'])(
    'never adopts a %s transport bound to another campaign on the same match (CF-H16)',
    async (role) => {
      const foreignSocket = mockSocket();
      const foreign = connectCampaignSyncTransport({
        expectedCampaignId: 'campaign-other',
        matchId: MATCH_ID,
        role,
        playerId: `${role}-player`,
        wireToken: 'wire-token',
        socketFactory: () => foreignSocket,
      });
      storeToken(`${role}-player`);
      mount(role);
      await settled();

      const results = connectSpy.mock.results.map((result) => result.value);
      expect(results.length).toBeGreaterThan(0);
      expect(results.every((value) => value === null)).toBe(true);
      expect(getActiveCampaignSyncTransport(MATCH_ID)).toBe(foreign);
      expect(foreignSocket.readyState).toBe(1);
    },
  );

  it('keeps one healthy socket across a remount against a legacy server (CF-H6)', async () => {
    jest.useFakeTimers();
    storeToken('host-player');
    const first = mount('host');
    await settled();
    expect(mockSockets).toHaveLength(1);
    const socket = mockSockets[0];
    // Precondition: the pin is about a BOUND transport (F's consumer active).
    expect(getActiveCampaignSyncTransport(MATCH_ID)?.campaignId).toBe(
      CAMPAIGN_ID,
    );

    await act(async () => {
      socket.inject(legacyFrame(-1, 'CampaignSnapshotPublished'));
      socket.inject(legacyFrame(1, 'CampaignDayAdvanced'));
    });
    await settled();
    first.unmount();
    mount('host');
    await settled();
    await act(async () => {
      jest.advanceTimersByTime(2 * QUIET_WINDOW_MS);
    });
    await settled();

    expect(mockSockets).toHaveLength(1);
    expect(socket.readyState).toBe(1);
  });

  describe('a guest’s connection', () => {
    beforeEach(() => storeToken('guest-player'));
    const status = (): HTMLElement => screen.getByTestId('campaign-sync-state');
    const say = (frame: unknown): void =>
      act(() => mockSockets.at(-1)?.inject(frame));
    /** A frame of the current server, which asks for a receipt. */
    const view = async (
      viewId: string,
      ...frame: Parameters<typeof legacyFrame>
    ): Promise<void> => {
      say({ ...legacyFrame(...frame), viewId });
      await settled();
    };
    const follow = async () => {
      const page = mount('guest', true);
      await settled();
      expect(status()).toHaveAttribute('data-sync-state', 'catching-up');
      await view('opening', -1, 'CampaignSnapshotPublished');
      expect(status()).toHaveAttribute('data-sync-state', 'live');
      return page;
    };
    const NOT_CONNECTED = /This window is not connected to the session\./;

    it('is up to date only until it closes for good', async () => {
      await follow();
      act(() => mockSockets[0].close());
      expect(status()).toHaveAttribute('data-sync-state', 'retrying');
      act(() => getActiveCampaignSyncTransport(MATCH_ID)?.close());
      expect(status()).toHaveAttribute('data-sync-state', 'blocked');
      expect(status()).toHaveTextContent(NOT_CONNECTED);
      // What was shared stays readable.
      expect(screen.getByTestId('guest-mirror-salvage')).toBeVisible();
    });

    it('is not up to date from a kept copy while a new one still waits', async () => {
      const page = await follow();
      page.unmount();
      act(() => getActiveCampaignSyncTransport(MATCH_ID)?.close());
      mount('guest', true);
      await settled();
      expect(mockSockets).toHaveLength(2);
      expect(status()).toHaveAttribute('data-sync-state', 'behind');
      await view('again', -1, 'CampaignSnapshotPublished');
      expect(status()).toHaveAttribute('data-sync-state', 'live');
    });

    it('is not up to date from a kept copy without a sign-in', async () => {
      const page = await follow();
      page.unmount();
      act(() => getActiveCampaignSyncTransport(MATCH_ID)?.close());
      window.sessionStorage.clear();
      mount('guest', true);
      await settled();
      expect(mockSockets).toHaveLength(1);
      expect(status()).toHaveTextContent(NOT_CONNECTED);
    });

    it('stays up to date on the next page while it is open', async () => {
      const page = await follow();
      page.unmount();
      mount('guest', true);
      await settled();
      expect(mockSockets).toHaveLength(1);
      expect(status()).toHaveAttribute('data-sync-state', 'live');
    });
  });

  describe('a guest whose access the host ended', () => {
    beforeEach(() => {
      _resetEndedCoopSessionsForTest();
      storeToken('guest-player');
    });

    const refusal = (reason: string): unknown => ({
      kind: 'Error',
      matchId: MATCH_ID,
      ts: TS,
      code: 'AUTH_REJECTED',
      reason,
    });
    const say = (frame: unknown): void =>
      act(() => mockSockets.at(-1)?.inject(frame));
    const status = (): HTMLElement => screen.getByTestId('campaign-sync-state');
    const ENDED = /host ended your access.*ask the host to invite you again/i;

    it.each(['membership-revoked', 'no-active-membership'])(
      'reads so after %s, also on the next page, until they are let in again',
      async (reason) => {
        const page = mount('guest', true);
        await settled();
        say({
          ...legacyFrame(-1, 'CampaignSnapshotPublished'),
          viewId: 'opening',
        });
        await settled();
        expect(status()).toHaveTextContent('Up to date');
        expect(screen.getByTestId('guest-mirror-salvage')).toBeVisible();

        say(refusal(reason));
        act(() => mockSockets.at(-1)?.close());
        expect(status()).toHaveTextContent(ENDED);
        expect(status()).toHaveAttribute('data-state', 'blocked');
        expect(screen.queryByTestId('guest-mirror-salvage')).toBeNull();
        expect(mockSockets).toHaveLength(1);

        page.unmount();
        mount('guest', true);
        expect(status()).toHaveTextContent(ENDED);
        await settled();
        expect(mockSockets).toHaveLength(2);
        const again = {
          ...legacyFrame(-1, 'CampaignSnapshotPublished'),
          viewId: 'again',
        };
        say(again);
        await settled();
        // Not installed while the page still held that access had ended; the
        // server hands a view over again until it is.
        expect(status()).not.toHaveTextContent('Up to date');
        say(again);
        await settled();
        expect(status()).toHaveTextContent('Up to date');
      },
    );

    it.each([
      [
        'the host decides on proposals',
        50_000,
        'The host decides on each one.',
      ],
      ['they can propose spending later', 0, /^You can propose spending once/],
    ])('no longer reads that %s', async (_what, balance, promise) => {
      mount('guest', false, MATCH_ID, 'finances');
      await settled();
      say(legacyFrame(0, 'CampaignSnapshotPublished', balance));
      expect(screen.getByText(promise)).toBeVisible();
      say(refusal('no-active-membership'));
      expect(status()).toHaveTextContent(ENDED);
      expect(screen.queryByText(promise)).toBeNull();
    });

    it('no longer reads on the dashboard what they can propose', async () => {
      mount('guest', true);
      await settled();
      say(legacyFrame(0, 'CampaignSnapshotPublished'));
      const offers = () => screen.queryAllByRole('link', { name: /^Propose/ });
      expect(offers()).toHaveLength(2);
      say(refusal('no-active-membership'));
      expect(status()).toHaveTextContent(ENDED);
      expect(offers()).toHaveLength(0);
    });

    // The server never lets a removed player back into the same session, so
    // being invited again means a new one.
    it('follows the next session without the notice, and not the old one', async () => {
      const page = mount('guest', true);
      await settled();
      say(legacyFrame(0, 'CampaignSnapshotPublished'));
      say(refusal('membership-revoked'));
      page.unmount();
      const invitedAgain = mount('guest', true);
      await settled();
      say(refusal('membership-revoked'));
      expect(status()).toHaveTextContent(ENDED);
      invitedAgain.unmount();

      const next = 'match-bind-next';
      storeToken('guest-player', next);
      mount('guest', true, next);
      await settled();
      say({
        ...legacyFrame(-1, 'CampaignSnapshotPublished'),
        matchId: next,
        viewId: 'opening',
      });
      await settled();
      say({ kind: 'MatchResumed', matchId: next, ts: TS });
      expect(status()).toHaveTextContent('Up to date');
      expect(screen.getByTestId('guest-mirror-salvage')).toBeVisible();
    });

    it('stays so on a page loaded afterwards, without trying to connect again', async () => {
      jest.useFakeTimers();
      mount('guest', true);
      await settled();
      say(refusal('membership-revoked'));
      expect(status()).toHaveTextContent(ENDED);
      for (let round = 0; round < 4; round += 1) {
        act(() => {
          jest.advanceTimersByTime(QUIET_WINDOW_MS + 1);
        });
        await settled();
      }
      expect(mockSockets).toHaveLength(1);
      expect(screen.queryByText(/could not connect/i)).toBeNull();
      expect(status()).toHaveTextContent(ENDED);
    });
  });
});
