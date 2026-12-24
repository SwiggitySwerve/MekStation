/**
 * The shared battle rules mount on the co-op dashboard only, for the session
 * the campaign belongs to, and re-read after each saved campaign frame. The
 * panel itself is stubbed; its own behavior is covered beside it.
 */
import { act, cleanup, render, screen } from '@testing-library/react';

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

interface IFakeSocket extends ICampaignSyncWebSocket {
  inject(message: unknown): void;
}

const mockSockets: IFakeSocket[] = [];

jest.mock('../SharedBattleRulesPanelConnected', () => ({
  SharedBattleRulesPanelConnected: (props: {
    campaignId: string;
    sessionId: string;
    refreshKey: unknown;
  }) => (
    <p data-testid="shared-rules-stub">
      {`${props.campaignId}|${props.sessionId}|${String(props.refreshKey)}`}
    </p>
  ),
}));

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
            const socket: IFakeSocket = {
              readyState: 1,
              onopen: null,
              onmessage: null,
              onerror: null,
              onclose: null,
              send: () => undefined,
              close() {
                socket.readyState = 3;
                socket.onclose?.({});
              },
              inject(message: unknown) {
                socket.onmessage?.({ data: JSON.stringify(message) });
              },
            };
            mockSockets.push(socket);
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
// hook, so it is read through a non-hook name.
const campaignStoreApi = useCampaignStore;

const MATCH_ID = 'match-rules-3';
const CAMPAIGN_ID = 'campaign-rules-7';
const ROOM_CODE = 'RULES1';
const TS = '3025-01-01T00:00:00.000Z';

function campaignFor(role: 'host' | 'guest' | 'solo'): ICampaign {
  const campaign = {
    ...createCampaign('Rules Campaign', 'mercenary'),
    id: CAMPAIGN_ID,
  };
  if (role === 'solo') return campaign;
  return {
    ...campaign,
    coopSession:
      role === 'host'
        ? createHostCoopSession(ROOM_CODE, MATCH_ID)
        : createGuestCoopSession(MATCH_ID, ROOM_CODE),
  };
}

function mount(role: 'host' | 'guest' | 'solo', dashboardMount: boolean) {
  const campaign = campaignFor(role);
  campaignStoreApi().getState().switchCampaign(campaign);
  return render(
    <CampaignCoopRouteSurfaceConnected
      campaign={campaign}
      routeId="dashboard"
      dashboardMount={dashboardMount}
    />,
  );
}

async function settled(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  });
}

function frame(sequence: number, kind = 'CampaignEvent'): unknown {
  return {
    kind,
    matchId: MATCH_ID,
    ts: TS,
    event: {
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: TS,
      authorPlayerId: 'host-player',
      type: 'CampaignSnapshotPublished',
      scope: 'campaign',
      payload: {
        matchId: MATCH_ID,
        revision: 0,
        state: createEmptyCampaignState(CAMPAIGN_ID),
      },
    },
  };
}

beforeEach(() => {
  mockSockets.length = 0;
  useCampaignMirrorStore.getState().reset();
  resetCampaignStore();
  window.sessionStorage.clear();
  rememberHostedCoopMatch(MATCH_ID, 'member-player');
  storeCoopCampaignToken({
    matchId: MATCH_ID,
    playerId: 'member-player',
    wireToken: 'wire-token',
    displayName: 'Member',
  });
});

afterEach(() => {
  cleanup();
  _resetCampaignSyncTransportsForTest();
  useCampaignMirrorStore.getState().reset();
  resetCampaignStore();
  window.sessionStorage.clear();
});

describe('CampaignCoopRouteSurfaceConnected shared battle rules mount', () => {
  it('mounts nothing for a campaign without a co-op session', async () => {
    mount('solo', true);
    await settled();
    expect(screen.queryByTestId('shared-rules-stub')).not.toBeInTheDocument();
  });

  it('mounts nothing off the dashboard', async () => {
    mount('guest', false);
    await settled();
    expect(screen.queryByTestId('shared-rules-stub')).not.toBeInTheDocument();
  });

  it.each(['host', 'guest'] as const)(
    'mounts for the %s session and re-reads after each saved campaign frame',
    async (role) => {
      mount(role, true);
      await settled();
      const stub = screen.getByTestId('shared-rules-stub');
      expect(stub).toHaveTextContent(`${CAMPAIGN_ID}|${MATCH_ID}|0`);

      const socket = mockSockets.at(-1);
      expect(socket).toBeDefined();
      act(() => socket?.inject(frame(0)));
      await settled();
      expect(stub).toHaveTextContent(`${CAMPAIGN_ID}|${MATCH_ID}|1`);

      // A committed record save can also ride a snapshot frame.
      act(() => socket?.inject(frame(1, 'CampaignSnapshot')));
      await settled();
      expect(stub).toHaveTextContent(`${CAMPAIGN_ID}|${MATCH_ID}|2`);

      act(() =>
        socket?.inject({
          kind: 'Error',
          matchId: MATCH_ID,
          ts: TS,
          code: 'INTERNAL_ERROR',
        }),
      );
      await settled();
      expect(stub).toHaveTextContent(`${CAMPAIGN_ID}|${MATCH_ID}|2`);
    },
  );

  it.each(['host', 'guest'] as const)(
    're-reads on a rules notice for the %s session, applying and acknowledging nothing',
    async (role) => {
      mount(role, true);
      await settled();
      const stub = screen.getByTestId('shared-rules-stub');
      const socket = mockSockets.at(-1);
      const transport = getActiveCampaignSyncTransport(MATCH_ID);
      expect(socket && transport).toBeTruthy();
      const sent: unknown[] = [];
      if (socket) socket.send = (data) => sent.push(JSON.parse(data));
      const lastSeq = transport?.lastSeq();
      const mirrored = useCampaignMirrorStore.getState().lastSequence;
      const notice = {
        kind: 'CampaignRulesChanged',
        matchId: MATCH_ID,
        ts: TS,
      };

      act(() => socket?.inject(notice));
      await settled();
      expect(stub).toHaveTextContent(`${CAMPAIGN_ID}|${MATCH_ID}|1`);
      expect(sent).toEqual([]);
      expect(transport?.lastSeq()).toBe(lastSeq);
      expect(useCampaignMirrorStore.getState().lastSequence).toBe(mirrored);

      // Another match's notice, or one carrying anything more, re-reads nothing.
      act(() => socket?.inject({ ...notice, matchId: 'another-match' }));
      act(() => socket?.inject({ ...notice, sequence: 4 }));
      await settled();
      expect(stub).toHaveTextContent(`${CAMPAIGN_ID}|${MATCH_ID}|1`);
      expect(sent).toEqual([]);
    },
  );
});
