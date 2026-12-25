/**
 * The room-code guest's mirror store, fed the frames the server sent, holds
 * the same campaign state as the guest's server-side replica.
 */

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { campaignEventFromMessage } from '@/lib/campaign/coop/campaignSyncTransport';
import { campaignJsonEquals } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { countReplicaRows } from '@/lib/campaign/replica/__tests__/replicaTestHarness';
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
  replica,
  openRoomCodeGuestSession,
  closeRoomCodeGuestSession,
  bindGuest,
  joinGuest,
  joinEnvelope,
  activeGuestGrantId,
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

  it('resumes from the replica cursor and does not re-send history events', async () => {
    const entry = registry.get(MATCH_ID);
    expect(entry).not.toBeNull();
    await entry!.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: CAMPAIGN_ID,
      intentId: 'pre-join-day',
      payload: { days: 2 },
    });

    const first = await joinGuest();
    const grantId = activeGuestGrantId();
    const storedBefore = countReplicaRows(CAMPAIGN_ID, grantId);
    expect(storedBefore).toBeGreaterThan(0);
    first.close();

    const second = new MockWireSocket();
    await bindGuest(second);
    second.inbound(joinEnvelope());
    await drain(function () {
      return framesOf(second, 'CampaignSnapshot').length > 0;
    });

    const historyEvents = framesOf(second, 'CampaignEvent');
    expect(historyEvents).toHaveLength(0);
    const snapshot = guestSnapshotState(second);
    expect(snapshot.day).toBe(2);
    expect(snapshot.balance).toBe(1_000_000);
    const storedAfter = countReplicaRows(CAMPAIGN_ID, grantId);
    expect(storedAfter).toBe(storedBefore);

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
    await expect(guestMirrorAgreesWithReplica(second, grantId)).resolves.toBe(
      true,
    );
    expect(
      harness.grantStore.listGrants(CAMPAIGN_ID).filter(function (row) {
        return row.participantId === GUEST_ID && row.revokedAt === null;
      }),
    ).toHaveLength(1);
  });

  it('keeps readReplicaState in agreement with the applied guest mirror', async () => {
    const entry = registry.get(MATCH_ID);
    expect(entry).not.toBeNull();
    await entry!.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: CAMPAIGN_ID,
      intentId: 'pre-join-day',
      payload: { days: 1 },
    });
    const socket = await joinGuest();
    const grantId = activeGuestGrantId();
    await expect(guestMirrorAgreesWithReplica(socket, grantId)).resolves.toBe(
      true,
    );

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
    await expect(guestMirrorAgreesWithReplica(socket, grantId)).resolves.toBe(
      true,
    );
  });
});

/**
 * Applies guest frames into the mirror store and compares to replica
 * state. Returns a promise so callers can await the replica read.
 */
async function guestMirrorAgreesWithReplica(
  socket: MockWireSocket,
  grantId: string,
): Promise<boolean> {
  applyFramesToMirror(socket);
  const read = await replica.readReplicaState(CAMPAIGN_ID, grantId);
  const mirror = useCampaignMirrorStore.getState().campaign;
  return campaignJsonEquals(mirror, read.state);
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
