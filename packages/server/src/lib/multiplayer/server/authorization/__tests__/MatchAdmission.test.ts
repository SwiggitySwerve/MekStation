/**
 * Only members may connect to a match, and losing a seat closes the member's
 * connection.
 */

import { MockWireSocket } from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { makeSeatedHost } from '@/lib/multiplayer/server/projection/__tests__/seatedDuel.test-helpers';

const seatedLobby = () =>
  makeSeatedHost({
    matchId: 'match-admission',
    status: 'lobby',
    roomCode: 'ADMITX',
    seed: 7,
  });

describe('membership-gated socket admission', () => {
  it('a verified non-member is refused with typed frames only and never attaches', async () => {
    const { host, store, matchId } = await seatedLobby();
    // Post-lobby: occupancy IS membership; a stranger has no path in.
    await store.updateMatchMeta(matchId, { status: 'active' });
    const socket = new MockWireSocket();

    const viewer = await host.admitSocket(socket, 'pid_stranger');
    expect(viewer).toBeNull();
    expect(socket.readyState).toBe(3);
    // The ONLY frames ever sent: typed Error then Close. No baseline,
    // replay, lobby, or event payload preceded the resolver verdict.
    expect(socket.sent.map((frame) => frame.kind)).toEqual(['Error', 'Close']);
    expect(socket.sent[0]).toMatchObject({ code: 'AUTH_REJECTED' });
  });

  it('a seated member admits, attaches, and carries seat-derived scope', async () => {
    const { host } = await seatedLobby();
    const socket = new MockWireSocket();

    const viewer = await host.admitSocket(socket, 'pid_guest');
    expect(viewer).not.toBeNull();
    expect(viewer?.participantId).toBe('bravo-1');
    expect(viewer?.ownedForceIds).toEqual(['bravo-1']);
    expect(viewer?.role).toBe('player');
    expect(socket.readyState).toBe(1);
    expect(socket.sent).toEqual([]);
  });

  it('membership derives from durable seats - a store change is the revocation', async () => {
    const { host, store, matchId } = await seatedLobby();
    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    expect(await host.admitSocket(hostSocket, 'pid_host')).not.toBeNull();
    expect(await host.admitSocket(guestSocket, 'pid_guest')).not.toBeNull();

    // Post-lobby, occupancy IS membership: start the match, then
    // durably vacate the guest's seat and revalidate (the lobby
    // dispatcher runs this after every mutation).
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      status: 'active',
      seats: (meta.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
      ),
    });
    await host.revalidateAttachedViewers();

    // Revoked member: typed close, socket closed.
    expect(guestSocket.readyState).toBe(3);
    expect(
      guestSocket.sent.some(
        (frame) => frame.kind === 'Close' && frame.code === 'AUTH_REJECTED',
      ),
    ).toBe(true);
    // Healthy control member: untouched.
    expect(hostSocket.readyState).toBe(1);

    // Reconnect by the revoked member is refused at admission.
    const reconnect = new MockWireSocket();
    expect(await host.admitSocket(reconnect, 'pid_guest')).toBeNull();
    expect(reconnect.readyState).toBe(3);

    // The healthy member can still re-admit (control).
    const hostReconnect = new MockWireSocket();
    expect(await host.admitSocket(hostReconnect, 'pid_host')).not.toBeNull();
  });

  it('a verified room-code joiner admits during lobby BEFORE occupying a seat', async () => {
    const { host, store, matchId } = await seatedLobby();
    // Open a joinable human seat (vacate bravo-1) while still in lobby.
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: (meta.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
      ),
    });

    const socket = new MockWireSocket();
    const viewer = await host.admitSocket(socket, 'pid_joiner');
    // Lobby invitee: member with no owned forces until OccupySeat.
    expect(viewer).not.toBeNull();
    expect(viewer?.ownedForceIds).toEqual([]);
    expect(socket.readyState).toBe(1);

    // Once the match starts without them, the invitee path closes.
    await store.updateMatchMeta(matchId, { status: 'active' });
    const late = new MockWireSocket();
    expect(await host.admitSocket(late, 'pid_joiner')).toBeNull();
  });

  it('an attached invitee is kicked when the last joinable seat fills', async () => {
    const { host, store, matchId } = await seatedLobby();
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: (meta.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
      ),
    });
    const inviteeSocket = new MockWireSocket();
    expect(await host.admitSocket(inviteeSocket, 'pid_watcher')).not.toBeNull();

    // Someone else takes the last open human seat.
    const open = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: (open.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1'
          ? {
              ...seat,
              occupant: { playerId: 'pid_faster', displayName: 'Faster' },
            }
          : seat,
      ),
    });
    await host.revalidateAttachedViewers();
    expect(inviteeSocket.readyState).toBe(3);
  });

  it('a status-only transition changes the membership epoch', async () => {
    const { store, matchId } = await seatedLobby();
    const source = new MatchSeatMembershipSource(store);
    const epochOfHost = async () =>
      (await source.lookupMembership('pid_host', matchId))!.membershipRevision;
    const lobbyEpoch = await epochOfHost();
    await store.updateMatchMeta(matchId, { status: 'active' });
    const activeEpoch = await epochOfHost();
    expect(activeEpoch).not.toBe(lobbyEpoch);
  });

  it('an AI seat with a leftover occupant never mints membership', async () => {
    const { store, matchId } = await seatedLobby();
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      status: 'active',
      seats: (meta.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1'
          ? {
              ...seat,
              kind: 'ai' as const,
              occupant: { playerId: 'pid_guest', displayName: 'Ghost' },
            }
          : seat,
      ),
    });
    const source = new MatchSeatMembershipSource(store);
    expect(await source.lookupMembership('pid_guest', matchId)).toBeNull();
  });

  it('an infrastructure failure is NOT revocation - attached members stay', async () => {
    const { host, store } = await seatedLobby();
    const socket = new MockWireSocket();
    expect(await host.admitSocket(socket, 'pid_guest')).not.toBeNull();

    // Break the store AFTER admission.
    jest
      .spyOn(store, 'getMatchMeta')
      .mockRejectedValue(new Error('disk exploded'));
    await host.revalidateAttachedViewers();
    expect(socket.readyState).toBe(1);

    // But NEW admission fails closed with an infra close, not an auth
    // verdict.
    const fresh = new MockWireSocket();
    expect(await host.admitSocket(fresh, 'pid_host')).toBeNull();
    expect(fresh.readyState).toBe(3);
    expect(
      fresh.sent.some(
        (frame) => frame.kind === 'Close' && frame.code === 'INTERNAL_ERROR',
      ),
    ).toBe(true);
  });

  it('the seat membership source is durable-state-only', async () => {
    const { store, matchId } = await seatedLobby();
    const source = new MatchSeatMembershipSource(store);

    const guest = await source.lookupMembership('pid_guest', matchId);
    expect(guest?.participantId).toBe('bravo-1');
    expect(guest?.principalKind).toBe('human');

    const stranger = await source.lookupMembership('pid_stranger', matchId);
    expect(stranger).toBeNull();

    const unknownMatch = await source.lookupMembership(
      'pid_guest',
      'no-such-match',
    );
    expect(unknownMatch).toBeNull();

    // The epoch changes exactly when durable membership changes.
    const epochOfHost = async () =>
      (await source.lookupMembership('pid_host', matchId))!.membershipRevision;
    const before = await epochOfHost();
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: (meta.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
      ),
    });
    const after = await epochOfHost();
    expect(after).not.toBe(before);
  });
});
