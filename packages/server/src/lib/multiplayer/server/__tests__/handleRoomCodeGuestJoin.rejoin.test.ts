/**
 * Every room-code join composes the guest's baseline from the host log, a
 * rejoin included: nothing is stored for the guest, and a copy an earlier
 * build stored is neither read nor changed.
 */

import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import {
  EVENT_TS,
  REVOKED_AT,
} from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  MockWireSocket,
  drain,
  framesOf,
  harnessGrantChannel,
  quietLogger,
} from './campaignGrantChannel.test-helpers';
import {
  CAMPAIGN_ID,
  COMMITTED_RULES,
  GM_MARKER,
  GUEST_ID,
  HOST_ID,
  ISSUER,
  MATCH_ID,
  SAVE_SECRET_PILOT,
  activeGuestGrantId,
  advanceDay,
  appendGmFunds,
  appendWithheldRulesSave,
  bindGuest,
  closeRoomCodeGuestSession,
  entry,
  guestSnapshotState,
  harness,
  joinEnvelope,
  joinGuest,
  openRoomCodeGuestSession,
  registry,
} from './handleRoomCodeGuestJoin.test-helpers';

/** How many CampaignDayAdvanced frames `socket` received. */
function dayFrames(socket: MockWireSocket): number {
  return framesOf(socket, 'CampaignEvent').filter(
    (frame) => frame.event.type === 'CampaignDayAdvanced',
  ).length;
}

/** Every stored row of any guest copy. */
function storedCopies(): readonly unknown[] {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT * FROM event_journal_events
       WHERE stream_type = 'campaign-replica'
       ORDER BY stream_id, stream_revision`,
    )
    .all();
}

describe('room-code guest rejoin', () => {
  beforeEach(openRoomCodeGuestSession);
  afterEach(closeRoomCodeGuestSession);

  it('stores no copy on join, live delivery or rejoin', async () => {
    const first = await joinGuest();
    await advanceDay('live-day');
    await drain(() => dayFrames(first) > 0);
    first.close();
    await joinGuest();
    expect(storedCopies()).toEqual([]);
  });

  it('reads house rules changed and cleared while the guest was away', async () => {
    const changed: CampaignHouseRules = { ...COMMITTED_RULES, revision: 9 };
    await appendGmFunds(entry().host, GM_MARKER, 42);
    await appendWithheldRulesSave(entry().host, COMMITTED_RULES);
    const first = await joinGuest();
    expect(guestSnapshotState(first).houseRules).toEqual(COMMITTED_RULES);
    first.close();

    await appendWithheldRulesSave(entry().host, changed);
    const second = await joinGuest();
    expect(guestSnapshotState(second).houseRules).toEqual(changed);
    second.close();

    await appendWithheldRulesSave(entry().host, undefined);
    const third = await joinGuest();
    expect('houseRules' in guestSnapshotState(third)).toBe(false);
  });

  it('shows nothing of game-master events on first join or rejoin', async () => {
    await appendGmFunds(entry().host, GM_MARKER, 42);
    const first = await joinGuest();
    first.close();
    await appendGmFunds(entry().host, `${GM_MARKER}-AWAY`, 7);
    await appendWithheldRulesSave(entry().host, COMMITTED_RULES);
    await advanceDay('day-while-away');
    const second = await joinGuest();

    expect(guestSnapshotState(second).day).toBe(1);
    for (const socket of [first, second]) {
      expect(guestSnapshotState(socket).balance).toBe(1_000_000);
      expect(JSON.stringify(socket.sent)).not.toContain(GM_MARKER);
      expect(JSON.stringify(socket.sent)).not.toContain(SAVE_SECRET_PILOT);
    }
  });

  it('rechecks the grant before retrying a lost baseline, without waiting for another commit', async () => {
    const socket = new MockWireSocket();
    jest.useFakeTimers();
    try {
      await bindGuest(socket);
      socket.inbound({ ...joinEnvelope(), guestViews: true });
      await jest.advanceTimersByTimeAsync(0);
      expect(framesOf(socket, 'CampaignSnapshot')).toHaveLength(1);
      harness.grantStore.revokeGrant(activeGuestGrantId(), REVOKED_AT);
      await jest.advanceTimersByTimeAsync(5000);
      expect(framesOf(socket, 'CampaignSnapshot')).toHaveLength(1);
      expect(framesOf(socket, 'Close')).toEqual([
        expect.objectContaining({
          code: 'AUTH_REJECTED',
          reason: 'no-active-membership',
        }),
      ]);
      expect(entry().syncSession.isParticipantAttached(GUEST_ID)).toBe(false);
    } finally {
      socket.close();
      jest.useRealTimers();
    }
  });

  it('cuts the guest off at the next event once the grant is withdrawn', async () => {
    const socket = await joinGuest();
    harness.grantStore.revokeGrant(activeGuestGrantId(), REVOKED_AT);
    await advanceDay('day-after-the-withdrawal');
    await drain(() => socket.closes.length > 0);
    await advanceDay('another-day');
    await drain();

    expect(dayFrames(socket)).toBe(0);
    expect(socket.closes).toHaveLength(1);
    expect(framesOf(socket, 'Close')).toEqual([
      expect.objectContaining({
        code: 'AUTH_REJECTED',
        reason: 'no-active-membership',
      }),
    ]);
    expect(entry().syncSession.isParticipantAttached(GUEST_ID)).toBe(false);
  });

  it('ignores a copy an earlier build stored and leaves it as it was', async () => {
    const first = await joinGuest();
    first.close();
    const ingested = await new SQLiteCampaignReplicaStore(
      getSQLiteService().getDatabase(),
      () => EVENT_TS,
    ).ingest(CAMPAIGN_ID, activeGuestGrantId(), {
      deliveryEpochId: 'epoch-of-an-earlier-build',
      items: [
        {
          deliverySequence: 1,
          event: {
            type: 'CampaignSnapshotPublished',
            campaignId: CAMPAIGN_ID,
            ts: EVENT_TS,
            authorPlayerId: HOST_ID,
            scope: 'campaign',
            payload: {
              state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 13 },
              revision: 0,
            },
          },
        },
      ],
    });
    expect(ingested.kind).toBe('applied');
    const before = storedCopies();
    expect(before).toHaveLength(1);

    await advanceDay('day-after-the-copy');
    const second = await joinGuest();
    expect(guestSnapshotState(second)).toEqual(
      expect.objectContaining({ balance: 1_000_000, day: 1 }),
    );
    await advanceDay('live-day');
    await drain(() => dayFrames(second) > 0);
    expect(dayFrames(second)).toBe(1);
    expect(storedCopies()).toEqual(before);
  });

  it('joins a later session of the same campaign with the same grant', async () => {
    const first = await joinGuest();
    first.close();
    await advanceDay('last-day-of-the-first-session');
    const state = entry().host.getState();
    registry.dispose(MATCH_ID);

    const laterMatch = 'match-later-session';
    const laterCode = 'XYZ789';
    await registry.register(laterMatch, {
      campaignId: CAMPAIGN_ID,
      hostPlayerId: HOST_ID,
      roomCode: laterCode,
      state,
    });
    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: laterMatch,
      verifiedPlayerId: GUEST_ID,
      logger: quietLogger,
      grantChannel: harnessGrantChannel(harness, 'snapshot-plus-tail'),
      roomCodeGrantIssuer: ISSUER,
    });
    socket.inbound({
      ...joinEnvelope(),
      matchId: laterMatch,
      roomCode: laterCode,
    });
    await drain(() => framesOf(socket, 'CampaignSnapshot').length > 0);
    expect(guestSnapshotState(socket)).toEqual(
      expect.objectContaining({ balance: 1_000_000, day: 1 }),
    );
    expect(harness.grantStore.listGrants(CAMPAIGN_ID)).toHaveLength(1);
    registry.dispose(laterMatch);
  });

  it('serves the same guest twice at once', async () => {
    const [first, second] = await Promise.all([joinGuest(), joinGuest()]);
    expect(harness.grantStore.listGrants(CAMPAIGN_ID)).toHaveLength(1);
    expect(guestSnapshotState(first)).toEqual(guestSnapshotState(second));

    await advanceDay('both-tabs-day');
    await drain(() => dayFrames(first) > 0 && dayFrames(second) > 0);
    first.close();
    expect(entry().syncSession.isParticipantAttached(GUEST_ID)).toBe(true);
    await advanceDay('one-tab-day');
    await drain(() => dayFrames(second) > 1);
    expect([dayFrames(first), dayFrames(second)]).toEqual([1, 2]);
    expect(framesOf(first, 'CampaignSnapshot')).toHaveLength(1);
    expect(framesOf(second, 'CampaignSnapshot')).toHaveLength(1);
  });

  it.each(['nextSequence', 'getCampaignEvents'] as const)(
    'leaves nothing attached when the page closes while the join waits on %s',
    async (step) => {
      const log = entry().host.getEventLog();
      const read = log[step].bind(log) as (
        ...args: (number | undefined)[]
      ) => Promise<never>;
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      jest.spyOn(log, step).mockImplementation(async (...args) => {
        entered.resolve();
        await release.promise;
        return read(...args);
      });
      const pauseWatchers = jest.spyOn(entry().syncSession, 'onPauseChanged');
      const socket = new MockWireSocket();
      await bindGuest(socket);
      socket.inbound(joinEnvelope());
      await entered.promise;
      socket.close();
      release.resolve();
      // The last thing an answered join does is watch for a pause.
      await drain(() => pauseWatchers.mock.calls.length > 0);
      await drain();
      expect(pauseWatchers).toHaveBeenCalledTimes(1);
      expect(socket.sent).toEqual([]);
      expect(entry().syncSession.isParticipantAttached(GUEST_ID)).toBe(false);
    },
  );
});
