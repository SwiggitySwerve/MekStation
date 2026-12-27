/**
 * Human command and read authorization gate. Every kind of request is checked
 * against the players who are members now, and only the player seated on a
 * side may give its orders.
 */

import type { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import type { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { FakeMembershipSource } from '@/lib/multiplayer/server/__tests__/fakeMembershipSource.test-helpers';
import { socket as makeMockSocket } from '@/lib/multiplayer/server/__tests__/sequencedHost.test-helpers';
import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
  type IMembershipRecord,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  HUMAN_ACTION_KINDS,
  HumanActionAuthorizationError,
  authorizeHumanAction,
  type HumanActionKind,
  type IHumanActionRequest,
} from '@/lib/multiplayer/server/authorization/HumanActionAuthorizationGate';
import {
  MatchSeatMembershipSource,
  MembershipSourceUnavailableError,
} from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { makeSeatedHost } from '@/lib/multiplayer/server/projection/__tests__/seatedDuel.test-helpers';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

const HUMAN_ROW: IMembershipRecord = {
  principalId: 'user-player',
  principalKind: 'human',
  campaignId: 'campaign-alpha',
  campaignSessionId: 'session-1',
  matchId: 'match-9',
  participantId: 'participant-player',
  role: 'player',
  ownedForceIds: ['force-1'],
  membershipRevision: 3,
  active: true,
};

const STREAM_KINDS: ReadonlyArray<Exclude<HumanActionKind, 'command'>> = [
  'history-read',
  'branch',
  'timeline',
  'export',
  'private-audit',
];

/**
 * Minimal request per kind. Stream kinds name `session-1` so a viewer
 * of that session is in-scope unless a test overrides streamId.
 */
function requestForKind(
  kind: HumanActionKind,
  streamId = 'session-1',
): IHumanActionRequest {
  if (kind === 'command') return { kind: 'command' };
  return { kind, streamType: kind, streamId };
}

const seatedMatch = () =>
  makeSeatedHost({
    matchId: 'match-human-action',
    status: 'active',
    roomCode: 'ACTION',
    seed: 7,
  });

/**
 * Engine-mutating AdvancePhase envelope used by the real-host proofs.
 */
function advanceIntent(matchId: string, playerId: string): IIntent {
  return {
    kind: 'Intent',
    matchId,
    ts: nowIso(),
    playerId,
    intentId: `intent-${playerId}`,
    intent: { kind: 'AdvancePhase' },
  };
}

/**
 * Asserts the gate threw HumanActionAuthorizationError and returns it.
 */
async function expectHumanRefusal(
  run: () => Promise<unknown>,
): Promise<HumanActionAuthorizationError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof HumanActionAuthorizationError) return error;
    throw error;
  }
  throw new Error('expected HumanActionAuthorizationError');
}

async function admitCommandSockets(host: ServerMatchHost) {
  const guestSocket = makeMockSocket();
  const hostSocket = makeMockSocket();
  const secondGuestSocket = makeMockSocket();
  for (const [socket, playerId, key] of [
    [guestSocket, 'pid_guest', 'conn-guest'],
    [hostSocket, 'pid_host', 'conn-host'],
    [secondGuestSocket, 'pid_guest', 'conn-guest-second'],
  ] as const) {
    expect(await host.admitSocket(socket, playerId, key)).not.toBeNull();
  }
  for (const socket of [guestSocket, hostSocket, secondGuestSocket])
    socket.sent.length = 0;
  return { guestSocket, hostSocket, secondGuestSocket };
}

/**
 * The order was refused to its sender alone: no event was stored or applied,
 * nothing reached the other sockets and none was closed.
 */
async function expectRefusedOnlyToGuest(
  broadcasts: Awaited<ReturnType<ServerMatchHost['handleIntent']>>,
  {
    host,
    store,
    matchId,
    eventsBefore,
    sessionBefore,
    sockets,
  }: {
    readonly host: ServerMatchHost;
    readonly store: InMemoryMatchStore;
    readonly matchId: string;
    readonly eventsBefore: Awaited<ReturnType<InMemoryMatchStore['getEvents']>>;
    readonly sessionBefore: readonly unknown[];
    readonly sockets: Awaited<ReturnType<typeof admitCommandSockets>>;
  },
): Promise<void> {
  const { guestSocket, hostSocket, secondGuestSocket } = sockets;
  expect(broadcasts).toHaveLength(1);
  expect(broadcasts[0]).toMatchObject({
    kind: 'Error',
    code: 'AUTH_REJECTED',
    reason: 'Intent is not authorized.',
  });
  expect((await store.getEvents(matchId)).length).toBe(eventsBefore.length);
  expect(await store.getEvents(matchId)).toEqual(eventsBefore);
  expect(host.getSessionForTests().events).toEqual(sessionBefore);
  expect(guestSocket.sent).toEqual(broadcasts);
  expect(hostSocket.sent).toEqual([]);
  expect(secondGuestSocket.sent).toEqual([]);
  for (const socket of [guestSocket, hostSocket, secondGuestSocket])
    expect(socket.readyState).toBe(1);
}

afterEach(() => jest.restoreAllMocks());

describe('human action authorization gate', () => {
  it('each of the six kinds refuses when no current viewer exists', async () => {
    const source = new FakeMembershipSource();
    source.set(HUMAN_ROW);
    const resolver = new AuthorizedViewerResolver(source);

    for (const kind of HUMAN_ACTION_KINDS) {
      const error = await expectHumanRefusal(() =>
        authorizeHumanAction(
          resolver,
          'user-stranger',
          'session-1',
          requestForKind(kind),
        ),
      );
      expect(error.code).toBe('no-viewer');
      expect(error.message).toBe('Authorization refused');
      expect(error.message).not.toContain('user-stranger');
      expect(error.message).not.toContain('session-1');
    }
  });

  it('command scope escalation on a real host appends no event', async () => {
    const { host, store, matchId } = await seatedMatch();
    const { guestSocket, hostSocket, secondGuestSocket } =
      await admitCommandSockets(host);
    const refused = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const eventsBefore = await store.getEvents(matchId);
    const sessionBefore = [...host.getSessionForTests().events];

    const broadcasts = await host.handleIntent(
      advanceIntent(matchId, 'pid_host'),
      'conn-guest',
      'pid_guest',
    );

    await expectRefusedOnlyToGuest(broadcasts, {
      host,
      store,
      matchId,
      eventsBefore,
      sessionBefore,
      sockets: { guestSocket, hostSocket, secondGuestSocket },
    });
    expect(refused).toHaveBeenCalledWith(
      '[multiplayer] intent refused',
      expect.objectContaining({
        matchId,
        code: 'AUTH_REJECTED',
        diagnostic: 'player-mismatch',
      }),
    );
  });

  it('a seated member acting as themselves dispatches and appends', async () => {
    const { host, store, matchId } = await seatedMatch();
    const guestSocket = makeMockSocket();
    expect(await host.admitSocket(guestSocket, 'pid_guest')).not.toBeNull();
    const before = (await store.getEvents(matchId)).length;

    const broadcasts = await host.handleIntent(
      advanceIntent(matchId, 'pid_guest'),
      'conn-guest',
      'pid_guest',
    );

    expect(broadcasts.some((frame) => frame.kind === 'Event')).toBe(true);
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
    expect(guestSocket.sent.some((frame) => frame.kind === 'Event')).toBe(true);
  });

  it('an admitted member whose membership was revoked cannot command', async () => {
    const { host, store, matchId } = await seatedMatch();
    const { guestSocket, hostSocket, secondGuestSocket } =
      await admitCommandSockets(host);
    const refused = jest.spyOn(logger, 'warn').mockImplementation(() => {});

    // Revoke durably: start the match with the guest's seat vacated.
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      status: 'active',
      seats: (meta.seats ?? []).map((seat) =>
        seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
      ),
    });
    const eventsBefore = await store.getEvents(matchId);
    const sessionBefore = [...host.getSessionForTests().events];

    // playerId matches the connection principal, so only the gate's
    // fresh membership recheck can refuse this envelope.
    const broadcasts = await host.handleIntent(
      advanceIntent(matchId, 'pid_guest'),
      'conn-guest',
      'pid_guest',
    );

    await expectRefusedOnlyToGuest(broadcasts, {
      host,
      store,
      matchId,
      eventsBefore,
      sessionBefore,
      sockets: { guestSocket, hostSocket, secondGuestSocket },
    });
    expect(refused).toHaveBeenCalledWith(
      '[multiplayer] intent refused',
      expect.objectContaining({
        matchId,
        code: 'AUTH_REJECTED',
        diagnostic: 'command refused: no-viewer: Authorization refused',
      }),
    );
  });

  it('command force scope must be a subset of server-derived ownedForceIds', async () => {
    const source = new FakeMembershipSource();
    source.set(HUMAN_ROW);
    const resolver = new AuthorizedViewerResolver(source);

    const foreign = await expectHumanRefusal(() =>
      authorizeHumanAction(resolver, 'user-player', 'session-1', {
        kind: 'command',
        claimedForceIds: ['force-other'],
      }),
    );
    expect(foreign.code).toBe('scope-escalation');
    expect(foreign.message).toBe('Authorization refused');

    const owned = await authorizeHumanAction(
      resolver,
      'user-player',
      'session-1',
      { kind: 'command', claimedForceIds: ['force-1'] },
    );
    expect(owned.ownedForceIds).toEqual(['force-1']);

    const { store, matchId } = await seatedMatch();
    const seatedResolver = new AuthorizedViewerResolver(
      new MatchSeatMembershipSource(store),
    );
    const foreignSeat = await expectHumanRefusal(() =>
      authorizeHumanAction(seatedResolver, 'pid_guest', matchId, {
        kind: 'command',
        claimedForceIds: ['alpha-1'],
      }),
    );
    expect(foreignSeat.code).toBe('scope-escalation');
    const ownSeat = await authorizeHumanAction(
      seatedResolver,
      'pid_guest',
      matchId,
      { kind: 'command', claimedForceIds: ['bravo-1'] },
    );
    expect(ownSeat.ownedForceIds).toEqual(['bravo-1']);
  });

  it('non-human capability cannot pass the gate for any kind', async () => {
    const source = new FakeMembershipSource();
    source.set(HUMAN_ROW);
    source.set({
      ...HUMAN_ROW,
      principalId: 'job-effects-runner',
      principalKind: 'service',
    });
    const resolver = new AuthorizedViewerResolver(source);

    for (const kind of HUMAN_ACTION_KINDS) {
      const missingRow = await expectHumanRefusal(() =>
        authorizeHumanAction(
          resolver,
          'job-no-row',
          'session-1',
          requestForKind(kind),
        ),
      );
      expect(missingRow.code).toBe('no-viewer');

      const serviceRow = await expectHumanRefusal(() =>
        authorizeHumanAction(
          resolver,
          'job-effects-runner',
          'session-1',
          requestForKind(kind),
        ),
      );
      expect(serviceRow.code).toBe('no-viewer');
      expect(serviceRow.message).toBe(missingRow.message);
    }

    const control = await authorizeHumanAction(
      resolver,
      'user-player',
      'session-1',
      { kind: 'command' },
    );
    expect(control.principalId).toBe('user-player');
  });

  it('read kinds refuse another match without revealing whether it exists', async () => {
    const { store, matchId } = await seatedMatch();
    const otherMatchId = 'match-other-session';
    const now = new Date().toISOString();
    await store.createMatch({
      matchId: otherMatchId,
      hostPlayerId: 'pid_other',
      playerIds: ['pid_other'],
      sideAssignments: [{ playerId: 'pid_other', side: 'player' }],
      status: 'lobby',
      createdAt: now,
      updatedAt: now,
      config: { mapRadius: 4, turnLimit: 5 },
    });
    const resolver = new AuthorizedViewerResolver(
      new MatchSeatMembershipSource(store),
    );
    const missingId = 'match-does-not-exist';

    for (const kind of STREAM_KINDS) {
      const existingForeign = await expectHumanRefusal(() =>
        authorizeHumanAction(resolver, 'pid_guest', matchId, {
          kind,
          streamType: kind,
          streamId: otherMatchId,
        }),
      );
      const missingForeign = await expectHumanRefusal(() =>
        authorizeHumanAction(resolver, 'pid_guest', matchId, {
          kind,
          streamType: kind,
          entityRef: { matchId: missingId },
        }),
      );
      expect(existingForeign.code).toBe('wrong-session');
      expect(missingForeign.code).toBe('wrong-session');
      expect(existingForeign.message).toBe(missingForeign.message);
      expect(existingForeign.message).not.toContain(otherMatchId);
      expect(existingForeign.message).not.toContain(missingId);
    }
  });

  it('a broken store surfaces MembershipSourceUnavailableError from the gate', async () => {
    const { store, matchId } = await seatedMatch();
    const originalGet = store.getMatchMeta.bind(store);
    store.getMatchMeta = async () => {
      throw new Error('disk exploded');
    };
    const resolver = new AuthorizedViewerResolver(
      new MatchSeatMembershipSource(store),
    );

    await expect(
      authorizeHumanAction(resolver, 'pid_guest', matchId, {
        kind: 'command',
      }),
    ).rejects.toBeInstanceOf(MembershipSourceUnavailableError);

    store.getMatchMeta = originalGet;
  });
});

describe('human action authorization gate extras', () => {
  it('a mismatched participant claim is scope-escalation, never a fallback', async () => {
    const source = new FakeMembershipSource();
    source.set(HUMAN_ROW);
    const resolver = new AuthorizedViewerResolver(source);
    const error = await expectHumanRefusal(() =>
      authorizeHumanAction(resolver, 'user-player', 'session-1', {
        kind: 'command',
        claimedParticipantId: 'participant-other',
      }),
    );
    expect(error.code).toBe('scope-escalation');

    const matched = await authorizeHumanAction(
      resolver,
      'user-player',
      'session-1',
      {
        kind: 'command',
        claimedParticipantId: 'participant-player',
      },
    );
    expect(matched.participantId).toBe('participant-player');
  });

  it('does not convert AuthorizedViewerError integrity failures into no-viewer', async () => {
    class TreacherousSource extends FakeMembershipSource {
      override async lookupMembership(): Promise<IMembershipRecord> {
        return { ...HUMAN_ROW, principalId: 'user-someone-else' };
      }
    }
    const source = new TreacherousSource();
    source.set(HUMAN_ROW);
    const resolver = new AuthorizedViewerResolver(source);
    await expect(
      authorizeHumanAction(resolver, 'user-player', 'session-1', {
        kind: 'command',
      }),
    ).rejects.toBeInstanceOf(AuthorizedViewerError);
  });
});
