/**
 * The room-code guest's mirror store, fed the frames the server sent, holds
 * the same campaign state as a baseline the server composes afterwards.
 */

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { mockCampaignSocket } from '@/components/campaign/coop/__tests__/coopSurfaceSocket.test-helpers';
import {
  campaignEventFromMessage,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { campaignJsonEquals } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import {
  MockWireSocket,
  drain,
  framesOf,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import {
  MATCH_ID,
  CAMPAIGN_ID,
  GUEST_ID,
  ROOM_CODE,
  bindGuest,
  advanceDay,
  harness,
  registry,
  openRoomCodeGuestSession,
  closeRoomCodeGuestSession,
  joinGuest,
  guestSnapshotState,
} from '@/lib/multiplayer/server/__tests__/handleRoomCodeGuestJoin.test-helpers';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { bindGuestCampaignViews } from '@/stores/campaign/guestCampaignView';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  useCampaignStore,
  resetCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

describe('room-code guest grant path', () => {
  beforeEach(async () => {
    await openRoomCodeGuestSession();
    useCampaignMirrorStore.getState().reset();
  });

  afterEach(async () => {
    await closeRoomCodeGuestSession();
  });

  it('rejoins at the current state and does not re-send history events', async () => {
    const entry = registry.get(MATCH_ID);
    expect(entry).not.toBeNull();
    await entry!.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: CAMPAIGN_ID,
      intentId: 'pre-join-day',
      payload: { days: 2 },
    });

    const first = await joinGuest();
    first.close();
    const second = await joinGuest();

    const historyEvents = framesOf(second, 'CampaignEvent');
    expect(historyEvents).toHaveLength(0);
    const snapshot = guestSnapshotState(second);
    expect(snapshot.day).toBe(2);
    expect(snapshot.balance).toBe(1_000_000);

    const beforeLive = second.sent.length;
    await entry!.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: CAMPAIGN_ID,
      intentId: 'post-rejoin-day',
      payload: { days: 1 },
    });
    await drain(function () {
      return second.sent.length > beforeLive;
    });
    expect(
      framesOf(second, 'CampaignEvent').some(function (frame) {
        return frame.event.type === 'CampaignDayAdvanced';
      }),
    ).toBe(true);
    await expect(mirrorAgreesWithFreshJoin(second)).resolves.toBe(true);
    expect(
      harness.grantStore.listGrants(CAMPAIGN_ID).filter(function (row) {
        return row.participantId === GUEST_ID && row.revokedAt === null;
      }),
    ).toHaveLength(1);
  });

  it('installs a lost day before the next purchase, then recovers a lost receipt without another edit', async () => {
    const server = new MockWireSocket();
    const client = mockCampaignSocket();
    const loadCampaign = useCampaignPersistenceStore.getState().loadCampaign;
    const store = useCampaignStore();
    store.getState().switchCampaign({
      ...createCampaign('Guest', 'mercenary'),
      id: CAMPAIGN_ID,
      coopSession: createGuestCoopSession(MATCH_ID, ROOM_CODE),
    });
    const identity = {
      matchId: MATCH_ID,
      playerId: GUEST_ID,
      wireToken: 'guest-wire',
    };
    storeCoopCampaignToken({ ...identity, displayName: 'Guest' });
    useCampaignPersistenceStore.setState({
      loadCampaign: jest.fn().mockResolvedValue(true),
    });
    jest.useFakeTimers();
    const transport = connectCampaignSyncTransport({
      ...identity,
      role: 'guest',
      roomCode: ROOM_CODE,
      expectedCampaignId: CAMPAIGN_ID,
      socketFactory: () => client,
    });
    const release = bindGuestCampaignViews(transport);
    const heard: string[] = [];
    transport.onFrame((message) => {
      const event = campaignEventFromMessage(message);
      if (event) heard.push(event.type);
    });
    const send = server.send.bind(server);
    let dropDay = true;
    let loseReceipt = false;
    server.send = (data) => {
      send(data);
      const message = JSON.parse(data) as IServerMessage;
      if (
        dropDay &&
        campaignEventFromMessage(message)?.type === 'CampaignDayAdvanced'
      ) {
        dropDay = false;
        return;
      }
      client.inject(message);
    };
    client.send = (data) => {
      if (loseReceipt && JSON.parse(data).kind === 'CampaignViewApplied') {
        loseReceipt = false;
        return;
      }
      server.inbound(data);
    };
    try {
      await bindGuest(server);
      client.onopen?.({});
      await jest.advanceTimersByTimeAsync(0);
      expect(heard).toEqual(['CampaignSnapshotPublished']);
      await advanceDay('lost-day');
      const purchase = await registry.get(MATCH_ID)!.host.applyHostIntent({
        kind: 'SpendFunds',
        campaignId: CAMPAIGN_ID,
        intentId: 'buy-parts',
        payload: { amount: 10_000, reason: 'Parts' },
      });
      expect(purchase.ok).toBe(true);
      expect(heard).toEqual(['CampaignSnapshotPublished']);
      loseReceipt = true;
      await jest.advanceTimersByTimeAsync(1000);
      expect(useCampaignMirrorStore.getState().campaign).toMatchObject({
        day: 1,
        balance: 1_000_000,
      });
      await jest.advanceTimersByTimeAsync(2000);
      expect(useCampaignMirrorStore.getState().campaign).toMatchObject({
        day: 1,
        balance: 990_000,
      });
      expect(store.getState().campaign?.finances.balance).toMatchObject({
        amount: 990_000,
      });
      expect(heard).toEqual([
        'CampaignSnapshotPublished',
        'CampaignDayAdvanced',
        'FundsChanged',
      ]);
      const sent = framesOf(server, 'CampaignEvent');
      expect(sent.map((frame) => frame.event.sequence)).toEqual([1, 1, 1, 2]);
      await jest.advanceTimersByTimeAsync(5000);
      expect(framesOf(server, 'CampaignEvent')).toEqual(sent);
    } finally {
      release();
      transport.close();
      server.close();
      jest.useRealTimers();
      useCampaignPersistenceStore.setState({ loadCampaign });
      resetCampaignStore();
      window.sessionStorage.clear();
    }
  });

  it.each([
    ['an empty mirror behind another campaign', false, null],
    ['the mirror of another campaign, hidden', false, 'visited'],
    ['a mirror ahead of a restored source', true, CAMPAIGN_ID],
    ['a hidden mirror ahead of a restored source', false, CAMPAIGN_ID],
  ])(
    'lets the campaign go on once a guest opens over %s',
    async (_name, showing, held) => {
      const { loadCampaign } = useCampaignPersistenceStore.getState();
      const store = useCampaignStore();
      store.getState().switchCampaign(
        showing
          ? {
              ...createCampaign('Guest', 'mercenary'),
              id: CAMPAIGN_ID,
              coopSession: createGuestCoopSession(MATCH_ID, ROOM_CODE),
            }
          : { ...createCampaign('Own', 'mercenary'), id: 'own' },
      );
      const shown = store.getState().campaign;
      if (held) {
        const mirror = useCampaignMirrorStore.getState();
        mirror.beginMirror(
          { hostPeerId: 'pid_host', guestPeerId: GUEST_ID },
          GUEST_ID,
        );
        mirror.applySnapshot({
          type: 'CampaignSnapshotPublished',
          sequence: -1,
          campaignId: held,
          ts: '3025-01-01T00:00:00.000Z',
          authorPlayerId: 'pid_host',
          scope: 'campaign',
          payload: { revision: 40, state: createEmptyCampaignState(held) },
        });
      }
      const identity = {
        matchId: MATCH_ID,
        playerId: GUEST_ID,
        wireToken: 'guest-wire',
      };
      storeCoopCampaignToken({ ...identity, displayName: 'Guest' });
      const read = jest.fn().mockResolvedValue(true);
      useCampaignPersistenceStore.setState({ loadCampaign: read });
      jest.useFakeTimers();
      const server = new MockWireSocket();
      const client = mockCampaignSocket();
      const send = server.send.bind(server);
      server.send = (data) => {
        send(data);
        client.inject(JSON.parse(data));
      };
      client.send = (data) => server.inbound(data);
      const transport = connectCampaignSyncTransport({
        ...identity,
        role: 'guest',
        roomCode: ROOM_CODE,
        expectedCampaignId: CAMPAIGN_ID,
        socketFactory: () => client,
      });
      const release = bindGuestCampaignViews(transport);
      try {
        await bindGuest(server);
        client.onopen?.({});
        await jest.advanceTimersByTimeAsync(0);
        const session = registry.get(MATCH_ID)!.syncSession;
        expect(await session.evaluateScenarioLaunch()).toMatchObject({
          ok: true,
        });
        await advanceDay('after-opening');
        await jest.advanceTimersByTimeAsync(0);
        expect(await session.evaluateScenarioLaunch()).toMatchObject({
          ok: true,
        });
        expect(useCampaignMirrorStore.getState()).toMatchObject({
          campaign: { campaignId: CAMPAIGN_ID, day: 1, balance: 1_000_000 },
          lastSequence: 1,
        });
        if (showing) expect(read).toHaveBeenCalled();
        else {
          expect(read).not.toHaveBeenCalled();
          expect(store.getState().campaign).toBe(shown);
        }
      } finally {
        release();
        transport.close();
        server.close();
        jest.useRealTimers();
        useCampaignPersistenceStore.setState({ loadCampaign });
        resetCampaignStore();
        window.sessionStorage.clear();
      }
    },
  );

  it('keeps the applied guest mirror equal to a fresh baseline', async () => {
    const entry = registry.get(MATCH_ID);
    expect(entry).not.toBeNull();
    await entry!.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: CAMPAIGN_ID,
      intentId: 'pre-join-day',
      payload: { days: 1 },
    });
    const socket = await joinGuest();
    await expect(mirrorAgreesWithFreshJoin(socket)).resolves.toBe(true);

    const beforeLive = socket.sent.length;
    await entry!.host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: 'live-spend',
      payload: { amount: 10_000, reason: 'Parts' },
    });
    await drain(function () {
      return socket.sent.length > beforeLive;
    });
    await expect(mirrorAgreesWithFreshJoin(socket)).resolves.toBe(true);
  });
});

/**
 * Applies guest frames into the mirror store and compares it to the
 * baseline another tab of the same guest is sent now.
 */
async function mirrorAgreesWithFreshJoin(
  socket: MockWireSocket,
): Promise<boolean> {
  applyFramesToMirror(socket);
  const fresh = await joinGuest();
  const mirror = useCampaignMirrorStore.getState().campaign;
  return campaignJsonEquals(mirror, guestSnapshotState(fresh));
}

/** Seeds the mirror store from CampaignSnapshot / CampaignEvent frames. */
function applyFramesToMirror(socket: MockWireSocket): void {
  const store = useCampaignMirrorStore.getState();
  store.reset();
  for (const message of socket.sent) {
    applyOneFrame(store, message);
  }
}

/** Applies one client-visible campaign frame into the mirror. */
function applyOneFrame(
  store: ReturnType<typeof useCampaignMirrorStore.getState>,
  message: IServerMessage,
): void {
  const event = campaignEventFromMessage(message);
  if (event === null) return;
  if (message.kind === 'CampaignSnapshot') {
    if (store.peers === null) {
      store.beginMirror(
        {
          hostPeerId: event.authorPlayerId,
          guestPeerId: GUEST_ID,
        },
        GUEST_ID,
      );
    }
    store.applySnapshot(event);
    return;
  }
  store.applyEvent(event);
}
