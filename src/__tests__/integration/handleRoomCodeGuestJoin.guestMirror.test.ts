/**
 * The room-code guest's mirror store, fed the frames the server sent, holds
 * the same campaign state as a baseline the server composes afterwards.
 */

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { campaignEventFromMessage } from '@/lib/campaign/coop/campaignSyncTransport';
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
  harness,
  registry,
  openRoomCodeGuestSession,
  closeRoomCodeGuestSession,
  joinGuest,
  guestSnapshotState,
} from '@/lib/multiplayer/server/__tests__/handleRoomCodeGuestJoin.test-helpers';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';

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
    store.applySnapshot(event, 0);
    return;
  }
  store.applyEvent(event);
}
