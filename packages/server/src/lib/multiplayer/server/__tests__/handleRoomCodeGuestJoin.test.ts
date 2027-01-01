/** The room-code guest join path; rejoins are in handleRoomCodeGuestJoin.rejoin.test.ts. */

import type { ICampaignSessionMembershipPort } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { roomCodeAdmitsGuest } from '@/lib/multiplayer/server/handleRoomCodeGuestJoin';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  MockWireSocket,
  drain,
  framesOf,
} from './campaignGrantChannel.test-helpers';
import {
  MATCH_ID,
  CAMPAIGN_ID,
  GUEST_ID,
  ROOM_CODE,
  GM_MARKER,
  VISIBLE_REASON,
  SAVE_SECRET_PILOT,
  COMMITTED_RULES,
  harness,
  registry,
  openRoomCodeGuestSession,
  closeRoomCodeGuestSession,
  bindGuest,
  joinGuest,
  joinEnvelope,
  advanceDay,
  appendGmFunds,
  appendWithheldRulesSave,
  guestSnapshotState,
} from './handleRoomCodeGuestJoin.test-helpers';

describe('roomCodeAdmitsGuest', () => {
  function entry(live: string | null) {
    // `roomCode`, the opening code, never changes; the live invite from
    // `getRoomCode()` can expire, and then the opening code must not admit.
    return {
      roomCode: ROOM_CODE,
      syncSession: { getRoomCode: () => live },
    } as unknown as Parameters<typeof roomCodeAdmitsGuest>[0];
  }

  it('refuses the original code once the invite expired', () => {
    expect(roomCodeAdmitsGuest(entry(null), ROOM_CODE)).toBe(false);
  });

  it('refuses a guest presenting nothing', () => {
    expect(roomCodeAdmitsGuest(entry(ROOM_CODE), undefined)).toBe(false);
  });
});

describe('room-code guest grant path', () => {
  beforeEach(async () => {
    await openRoomCodeGuestSession();
  });

  afterEach(async () => {
    await closeRoomCodeGuestSession();
  });

  it('hydrates pre-join history into the guest snapshot (empty-state trap)', async () => {
    await advanceDay('pre-join-day', 3);

    const socket = await joinGuest();
    const snapshot = guestSnapshotState(socket);
    expect(snapshot.balance).toBe(1_000_000);
    expect(snapshot.day).toBe(3);
    expect(snapshot.rosterUnits['unit-guest']?.designation).toBe('Guest Mech');
    expect(snapshot.forceUnits?.['force-guest']).toEqual(['unit-guest']);
    expect(framesOf(socket, 'CampaignGrantDelivery')).toHaveLength(0);
    expect(framesOf(socket, 'CampaignGrantSnapshot')).toHaveLength(0);
  });

  it('never puts gm-scope events in guest frames or projected state', async () => {
    const entry = registry.get(MATCH_ID);
    expect(entry).not.toBeNull();
    await appendGmFunds(entry!.host, GM_MARKER, 1_000_000);
    await entry!.host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: 'visible-spend',
      payload: { amount: 25_000, reason: VISIBLE_REASON },
    });

    const socket = await joinGuest();
    expect(JSON.stringify(socket.sent)).not.toContain(GM_MARKER);
    const snapshot = guestSnapshotState(socket);
    expect(snapshot.balance).toBe(975_000);
    expect(JSON.stringify(snapshot)).not.toContain(GM_MARKER);

    const beforeLive = socket.sent.length;
    await appendGmFunds(entry!.host, `${GM_MARKER}-LIVE`, 7);
    await advanceDay('post-join-day');
    await drain(function () {
      return socket.sent.length > beforeLive;
    });
    expect(JSON.stringify(socket.sent)).not.toContain(GM_MARKER);
    expect(
      framesOf(socket, 'CampaignEvent').some(function (frame) {
        return frame.event.type === 'CampaignDayAdvanced';
      }),
    ).toBe(true);
  });

  it('keeps proposal-to-approval on the existing arbiter path', async () => {
    const socket = await joinGuest();
    const before = socket.sent.length;
    socket.inbound({
      kind: 'CampaignProposal',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: GUEST_ID,
      proposal: {
        proposalId: 'proposal-spend',
        campaignId: CAMPAIGN_ID,
        proposingPlayerId: GUEST_ID,
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: CAMPAIGN_ID,
          intentId: 'intent-spend',
          payload: { amount: 50_000, reason: 'Ammo' },
        },
      },
    });
    await drain(function () {
      return (
        socket.sent.length > before &&
        socket.sent.some(function (message) {
          return isCommittedDecision(message);
        }) &&
        socket.sent.some(function (message) {
          return (
            message.kind === 'CampaignEvent' &&
            message.event.type === 'FundsChanged'
          );
        })
      );
    });
    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignDecision',
        proposalId: 'proposal-spend',
        result: expect.objectContaining({ status: 'committed' }),
      }),
    );
    expect(
      framesOf(socket, 'CampaignEvent').map((frame) => frame.event.payload),
    ).toEqual([expect.objectContaining({ balance: 950_000 })]);
  });

  it('carries committed rules hidden behind a GM fact into join and rejoin', async () => {
    // The save that commits the rules follows a GM-only fact, so the
    // baseline law withholds it from this campaign-scope guest. Only its
    // validated rules may cross, on first join and on a rejoin.
    const entry = registry.get(MATCH_ID);
    expect(entry).not.toBeNull();
    await appendGmFunds(entry!.host, GM_MARKER, 42);
    await appendWithheldRulesSave(entry!.host, COMMITTED_RULES);
    await advanceDay('after-rules-day', 2);

    const first = await joinGuest();
    const joined = guestSnapshotState(first);
    expect(joined.houseRules).toEqual(COMMITTED_RULES);
    expect(joined.day).toBe(2);
    expect(joined.balance).toBe(1_000_000);
    expect(joined.pilots[SAVE_SECRET_PILOT]).toBeUndefined();
    expect(JSON.stringify(first.sent)).not.toContain(GM_MARKER);
    expect(JSON.stringify(first.sent)).not.toContain(SAVE_SECRET_PILOT);
    first.close();

    const second = await joinGuest();
    const rejoined = guestSnapshotState(second);
    expect(rejoined.houseRules).toEqual(COMMITTED_RULES);
    expect(rejoined).toEqual(joined);
    expect(JSON.stringify(second.sent)).not.toContain(GM_MARKER);
    expect(JSON.stringify(second.sent)).not.toContain(SAVE_SECRET_PILOT);
  });

  it('does not issue a grant for an unknown room code', async () => {
    const socket = new MockWireSocket();
    await bindGuest(socket);
    const before = socket.sent.length;
    socket.inbound({
      ...joinEnvelope(),
      roomCode: 'WRONGX',
    });
    await drain(function () {
      return socket.sent.length > before;
    });
    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'Error',
        code: 'UNKNOWN_MATCH',
        reason: 'unknown-room-code',
      }),
    );
    expect(harness.grantStore.listGrants(CAMPAIGN_ID)).toHaveLength(0);
  });

  it('binds seats before streaming, refuses the third guest, and admits a seated rejoin', async () => {
    const membership = tacticalSeatMembership();
    const first = await joinGuest('pid_first', membership);
    await joinGuest('pid_second', membership);
    expect(framesOf(first, 'CampaignSnapshot')).toHaveLength(1);

    const refused = new MockWireSocket();
    await bindGuest(refused, 'pid_third', membership);
    refused.inbound(joinEnvelope('pid_third'));
    await drain(function () {
      return refused.closes.length > 0;
    });

    expect(framesOf(refused, 'CampaignSnapshot')).toHaveLength(0);
    expect(refused.sent).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'AUTH_REJECTED',
        reason: 'campaign-tactical-seats-full',
      }),
      expect.objectContaining({
        kind: 'Close',
        code: 'AUTH_REJECTED',
        reason: 'campaign-tactical-seats-full',
      }),
    ]);

    first.close();
    const rejoin = await joinGuest('pid_first', membership);
    expect(framesOf(rejoin, 'CampaignSnapshot')).toHaveLength(1);
  });

  it('serves a room-code guest when the durable bind reports already-bound', async () => {
    const bind = jest.fn(() => ({ kind: 'already-bound' as const }));
    const membership: ICampaignSessionMembershipPort = {
      isActive: () => false,
      isRevoked: () => false,
      bind,
      revoke: () => false,
    };

    const socket = await joinGuest(GUEST_ID, membership);

    expect(framesOf(socket, 'CampaignSnapshot')).toHaveLength(1);
    expect(bind).toHaveBeenCalledWith({
      campaignId: CAMPAIGN_ID,
      sessionId: MATCH_ID,
      participantId: GUEST_ID,
      seat: 'player',
    });
  });
});

/** In-memory tactical-seat adapter with the store's re-bind semantics. */
function tacticalSeatMembership(): ICampaignSessionMembershipPort {
  const active = new Set<string>();
  return {
    isActive: (_campaignId, _sessionId, participantId) =>
      active.has(participantId),
    isRevoked: () => false,
    bind: (input) => {
      if (input.seat === 'gm') return { kind: 'bound' };
      if (active.has(input.participantId)) return { kind: 'already-bound' };
      if (active.size >= 2) {
        return { kind: 'tactical-seats-full', limit: 2 };
      }
      active.add(input.participantId);
      return { kind: 'bound' };
    },
    revoke: (input) => active.delete(input.participantId),
  };
}

/** True when a CampaignDecision frame reports a committed proposal. */
function isCommittedDecision(message: IServerMessage): boolean {
  if (message.kind !== 'CampaignDecision') return false;
  const result = message.result;
  if (typeof result !== 'object' || result === null) return false;
  return Reflect.get(result, 'status') === 'committed';
}
