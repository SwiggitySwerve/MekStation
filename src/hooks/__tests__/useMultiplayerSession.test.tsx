import { act, renderHook, waitFor } from '@testing-library/react';

import type { IClientWebSocket } from '@/lib/multiplayer/client';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  IntentNoticeKind,
  useMultiplayerSession,
} from '@/hooks/useMultiplayerSession';
import { useP2PCommandGate } from '@/hooks/useP2PCommandGate';
import { passActivationIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  RECORDED_BATTLE_RELEASE,
  REPLAY_FIDELITY_READER_MAX_VERSION,
} from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';
import {
  advancePhase,
  createGameSession,
  passPhaseActivation,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  appendEvent,
  GameEventIdCollisionError,
  GameEventSequenceError,
} from '@/utils/gameplay/gameSessionEvents';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

jest.mock('@/utils/gameplay/gameSessionEvents', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/gameSessionEvents')
  >('@/utils/gameplay/gameSessionEvents');
  return { ...actual, appendEvent: jest.fn(actual.appendEvent) };
});

class MockSocket implements IClientWebSocket {
  sent: string[] = [];
  readyState = 1;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  emit(message: IServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const auth = { playerId: 'pid_host', token: 'token' };
const ts = '2026-04-30T00:00:00.000Z';

const pauseMessage: IServerMessage = {
  kind: 'MatchPaused',
  matchId: 'match-1',
  ts,
  reason: 'peer-pending',
  pendingSlots: ['bravo-1'],
  graceRemainingMs: 30_000,
  pendingExpiresAtMs: 40_000,
};
const abort = () => useGameplayStore.getState().setLocalMatchStatus('aborted');

function mountLifecycleSession(verifiedMissionHostId?: string) {
  const sockets: MockSocket[] = [];
  const view = renderHook(
    ({ matchId }: { matchId: string | null }) =>
      useMultiplayerSession('ws://example.test/socket', matchId, auth, {
        ...(verifiedMissionHostId && { verifiedMissionHostId }),
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    { initialProps: { matchId: 'match-1' as string | null } },
  );
  act(() => sockets[0].onopen?.({}));
  return { ...view, sockets };
}

describe('useMultiplayerSession terminal lifecycle', () => {
  it('advertises the reader max and terminates on the server reload-required error', () => {
    const { result, sockets, unmount } = mountLifecycleSession();
    expect(JSON.parse(sockets[0].sent[0])).toHaveProperty(
      'replayFidelityReaderMaxVersion',
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    // Old-client boundary: this build reads past the recorded-battle
    // producer, so a reader-3 client is the one the server must refuse.
    expect(REPLAY_FIDELITY_READER_MAX_VERSION).toBeGreaterThan(
      RECORDED_BATTLE_RELEASE.writer,
    );
    act(() =>
      sockets[0].emit({
        kind: 'Error',
        matchId: 'match-1',
        ts,
        code: 'PROTOCOL_VIOLATION',
        reason: 'reload-required: Reload this tab to open this match.',
      }),
    );
    expect(result.current.status).toBe('reload-required');
    expect(result.current.error?.reason).toContain('Reload this tab');
    expect(result.current.clientLifecycle?.ready).toBe(false);
    expect(result.current.clientLifecycle?.reconnectScheduled).toBe(false);
    expect(sockets[0].readyState).toBe(3);
    unmount();
  });

  it('turns an unexpected future mirror seed into a terminal reload-required failure', () => {
    const { result, sockets, unmount } = mountLifecycleSession();
    const events = buildEventLog().events.map((event, index) =>
      index === 0
        ? {
            ...event,
            payload: {
              ...event.payload,
              replayFidelityVersion: REPLAY_FIDELITY_READER_MAX_VERSION + 1,
            },
          }
        : event,
    );
    act(() => emitReplay(sockets[0], events));
    expect(result.current.status).toBe('reload-required');
    expect(result.current.error?.reason).toContain('Reload');
    expect(result.current.mirrorSession).toBeNull();
    expect(result.current.clientLifecycle?.ready).toBe(false);
    expect(sockets[0].readyState).toBe(3);
    unmount();
  });

  it.each([RECORDED_BATTLE_RELEASE.writer, REPLAY_FIDELITY_READER_MAX_VERSION])(
    'keeps a malformed producer %i opening distinct from an unsupported version',
    (version) => {
      const { result, sockets, unmount } = mountLifecycleSession();
      const events = buildEventLog().events.map((event, index) =>
        index === 0
          ? {
              ...event,
              payload: {
                ...event.payload,
                replayFidelityVersion: version,
                extraInvalid: true,
              },
            }
          : event,
      );
      act(() => emitReplay(sockets[0], events));
      expect(result.current.status).toBe('error');
      expect(result.current.error?.code).toBe('INVALID_HISTORY');
      expect(result.current.error?.reason).not.toContain('Reload');
      unmount();
    },
  );
  beforeEach(() => useGameplayStore.getState().reset());
  afterEach(() => useGameplayStore.getState().reset());

  it.each(['ready', 'MatchResumed'] as const)(
    'clears pause presentation and pending state together on %s',
    (recovery) => {
      const { result, sockets, unmount } = mountLifecycleSession();
      act(() => sockets[0].emit(pauseMessage));
      expect(result.current.pausedInfo).not.toBeNull();
      expect(result.current.error?.code).toBe('MATCH_PAUSED');
      expect(useGameplayStore.getState().localMatchStatus).toBe('hostPending');
      act(() => {
        if (recovery === 'ready') emitReplay(sockets[0], []);
        else sockets[0].emit({ kind: recovery, matchId: 'match-1', ts });
      });
      expect(result.current.status).toBe('ready');
      expect(result.current.pausedInfo).toBeNull();
      expect(result.current.error).toBeNull();
      expect(useGameplayStore.getState()).toMatchObject({
        localMatchStatus: 'live',
        localMatchGraceDeadlineMs: null,
        localMatchGraceRemainingMs: null,
      });
      unmount();
    },
  );

  it('clears pause presentation on close without resetting an aborted match', () => {
    const { result, sockets, unmount } = mountLifecycleSession();
    act(() => {
      sockets[0].emit(pauseMessage);
      abort();
      sockets[0].emit({
        kind: 'Close',
        matchId: 'match-1',
        ts,
        reason: 'Match closed',
      });
    });
    expect(result.current.status).toBe('closed');
    expect(result.current.pausedInfo).toBeNull();
    expect(result.current.error).toBeNull();
    expect(useGameplayStore.getState().localMatchStatus).toBe('aborted');
    unmount();
  });

  it.each(['paused', 'aborted'] as const)(
    'resets %s on WS teardown so a later P2P match is available',
    (status) => {
      const { sockets, unmount } = mountLifecycleSession();
      act(() =>
        status === 'paused' ? sockets[0].emit(pauseMessage) : abort(),
      );
      unmount();
      expect(useGameplayStore.getState()).toMatchObject({
        localMatchStatus: 'live',
        localMatchGraceDeadlineMs: null,
        localMatchGraceRemainingMs: null,
      });
      const nextMatch = renderHook(() => useP2PCommandGate('p2p-ROOM01'));
      expect(nextMatch.result.current?.available).toBe(true);
      nextMatch.unmount();
    },
  );

  it('resets when the match changes and ignores disposed socket callbacks', () => {
    const { result, sockets, rerender, unmount } = mountLifecycleSession();
    const staleMessage = sockets[0].onmessage;
    act(() => sockets[0].emit(pauseMessage));
    rerender({ matchId: 'match-2' });
    expect(useGameplayStore.getState().localMatchStatus).toBe('live');
    act(() => staleMessage?.({ data: JSON.stringify(pauseMessage) }));
    expect(useGameplayStore.getState().localMatchStatus).toBe('live');
    expect(result.current.error).toBeNull();
    unmount();
  });
});

function reasonPause(
  reason: 'gm-absent' | 'opponent-fault',
  pendingSlots: readonly string[] = [],
): IServerMessage {
  return pendingSlots.length > 0
    ? {
        kind: 'MatchPaused',
        matchId: 'match-1',
        ts,
        reason,
        pendingSlots: [...pendingSlots],
        graceRemainingMs: 30_000,
        pendingExpiresAtMs: 40_000,
      }
    : { kind: 'MatchPaused', matchId: 'match-1', ts, reason, pendingSlots: [] };
}

describe('useMultiplayerSession pause reasons', () => {
  beforeEach(() => useGameplayStore.getState().reset());
  afterEach(() => useGameplayStore.getState().reset());

  it.each([
    ['gm-absent', 'Waiting for the GM to return.'],
    [
      'opponent-fault',
      'The server opponent hit an error; rejoining the match retries it.',
    ],
  ] as const)(
    'pauses on %s without inventing a reconnect grace',
    (reason, message) => {
      const { result, sockets, unmount } = mountLifecycleSession();
      act(() => sockets[0].emit(reasonPause(reason)));
      expect(result.current.status).toBe('paused');
      expect(result.current.pausedInfo).toEqual({
        reason,
        pendingSlots: [],
        graceRemainingMs: 0,
        pendingExpiresAtMs: null,
      });
      expect(result.current.error).toEqual({
        code: 'MATCH_PAUSED',
        reason: message,
      });
      expect(useGameplayStore.getState()).toMatchObject({
        localMatchStatus: 'live',
        localMatchGraceDeadlineMs: null,
        localMatchGraceRemainingMs: null,
      });
      unmount();
    },
  );

  it('drops the peer grace when the snapshot no longer names a pending seat', () => {
    const { result, sockets, unmount } = mountLifecycleSession();
    act(() => sockets[0].emit(pauseMessage));
    expect(useGameplayStore.getState().localMatchStatus).toBe('hostPending');
    act(() => sockets[0].emit(reasonPause('gm-absent')));
    expect(result.current.status).toBe('paused');
    expect(result.current.pausedInfo?.reason).toBe('gm-absent');
    expect(useGameplayStore.getState()).toMatchObject({
      localMatchStatus: 'live',
      localMatchGraceDeadlineMs: null,
    });
    unmount();
  });

  it('keeps the peer grace when a GM-absent snapshot still names a pending seat', () => {
    const { result, sockets, unmount } = mountLifecycleSession();
    act(() => sockets[0].emit(reasonPause('gm-absent', ['bravo-1'])));
    expect(result.current.pausedInfo).toEqual({
      reason: 'gm-absent',
      pendingSlots: ['bravo-1'],
      graceRemainingMs: 30_000,
      pendingExpiresAtMs: 40_000,
    });
    expect(useGameplayStore.getState()).toMatchObject({
      localMatchStatus: 'hostPending',
      localMatchGraceDeadlineMs: 40_000,
    });
    unmount();
  });
});

describe('useMultiplayerSession reconnect lifecycle', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  afterEach(() => {
    useGameplayStore.getState().reset();
  });

  it('maps MatchPaused countdowns into local reconnect status', async () => {
    const sockets: MockSocket[] = [];
    const { result, unmount } = renderHook(() =>
      useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    );

    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].onopen?.({});
      sockets[0].emit({
        kind: 'LobbyUpdated',
        matchId: 'match-1',
        ts,
        seats: [],
        status: 'active',
        hostPlayerId: 'pid_host',
      });
      sockets[0].emit({
        kind: 'MatchPaused',
        matchId: 'match-1',
        ts,
        reason: 'peer-pending',
        pendingSlots: ['bravo-1'],
        graceRemainingMs: 30_000,
        pendingExpiresAtMs: Date.now() + 30_000,
      });
    });

    expect(result.current.status).toBe('paused');
    expect(result.current.error).toEqual({
      code: 'MATCH_PAUSED',
      reason: 'Waiting for a player to come back.',
    });
    expect(useGameplayStore.getState().localMatchStatus).toBe('guestPending');
    expect(
      useGameplayStore.getState().localMatchGraceRemainingMs,
    ).toBeGreaterThan(29_900);

    act(() => {
      sockets[0].emit({
        kind: 'MatchResumed',
        matchId: 'match-1',
        ts,
      });
    });

    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(useGameplayStore.getState().localMatchStatus).toBe('live');

    unmount();
  });
});

// =============================================================================
// complete-multiplayer-game-surface — mirror session + intent forwarder
// =============================================================================

/**
 * Build a small authoritative event log through the engine reducer so
 * the hook test feeds the mirror builder a representative stream.
 */
function buildEventLog(shared = false): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    {
      ...(shared && { sequencedTurns: true }),
      id: 'match-1',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  session = startGame(session, GameSide.Player);
  if (shared) {
    const dice = [6, 6, 1, 1];
    session = chooseFirstMover(
      rollInitiative(session, undefined, () => dice.shift()!),
      GameSide.Player,
      GameSide.Player,
    );
    if (session.currentState.phase !== GamePhase.Movement)
      session = advancePhase(session);
    expect(session.currentState.phase).toBe(GamePhase.Movement);
    return session;
  }
  session = rollInitiative(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

/**
 * Serves one replay on the open socket: ReplayStart (carrying `marker`
 * when given), then the body (see emitReplayBody).
 */
function emitReplay(
  socket: MockSocket,
  events: readonly unknown[],
  marker: { readonly replacesStream?: true } = {},
): void {
  emitReplayStart(socket, events.length, marker);
  emitReplayBody(socket, events);
}

/** Sends a ReplayStart for `totalEvents` items, carrying `marker` when given. */
function emitReplayStart(
  socket: MockSocket,
  totalEvents: number,
  marker: { readonly replacesStream?: true } = {},
): void {
  socket.emit({
    kind: 'ReplayStart',
    matchId: 'match-1',
    ts,
    fromSeq: 0,
    totalEvents,
    ...marker,
  } as IServerMessage);
}

/** Sends one chunk numbering `events` 0..n-1 in delivery space, then ReplayEnd. */
function emitReplayBody(socket: MockSocket, events: readonly unknown[]): void {
  socket.emit({
    kind: 'ReplayChunk',
    matchId: 'match-1',
    ts,
    events: [...events],
    deliverySequences: events.map((_event, index) => index),
  });
  socket.emit({
    kind: 'ReplayEnd',
    matchId: 'match-1',
    ts,
    toSeq: Math.max(0, events.length - 1),
  });
}

describe('useMultiplayerSession last order', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    sessionStorage.clear();
  });

  /** A page that has the battle on its screen. */
  function openPage(events: readonly unknown[] = []) {
    const page = mountLifecycleSession();
    act(() => emitReplay(page.sockets[0], events));
    const orders = () =>
      page.sockets[0].sent
        .map((text) => JSON.parse(text) as { kind: string; intentId?: string })
        .filter(({ kind }) => kind === 'Intent');
    return { ...page, orders };
  }

  it.each(['unconfirmed', 'refused'] as const)(
    'recovers a mission host’s %s concession only with verified host identity',
    (outcome) => {
      const page = openPage();
      act(() =>
        page.result.current.sendIntent({
          kind: 'Concede',
          side: GameSide.Player,
        }),
      );
      const intentId = page.orders()[0].intentId!;
      page.unmount();
      // The client asks again about unconfirmed orders after every reload.
      function reopen(hostId?: string) {
        const back = mountLifecycleSession(hostId);
        const socket = back.sockets[0];
        act(() => {
          emitReplay(socket, buildEventLog().events);
          if (
            socket.sent.some(
              (frame) => JSON.parse(frame).kind === 'OrderInquiry',
            )
          )
            socket.emit({
              kind: 'OrderStatus',
              matchId: 'match-1',
              ts,
              intentId,
              result: outcome,
            });
        });
        return back;
      }
      for (const hostId of [
        undefined,
        'pid_other',
        auth.playerId,
        auth.playerId,
      ]) {
        const back = reopen(hostId);
        if (hostId === auth.playerId)
          expect(back.result.current.intentError).toMatchObject({
            order: 'Concede',
            side: 'player',
            ...(outcome === 'unconfirmed' && {
              kind: IntentNoticeKind.LastOrderUnconfirmed,
            }),
          });
        else expect(back.result.current.intentError).toBeNull();
        back.unmount();
      }
    },
  );

  function shareBoard(socket: MockSocket) {
    act(() =>
      socket.emit({
        kind: 'LobbyUpdated',
        matchId: 'match-1',
        hostPlayerId: auth.playerId,
        ts,
        status: 'active',
        seats: defaultSeats('1v1').map((seat) => ({
          ...seat,
          ready: true,
          occupant: {
            playerId: auth.playerId,
            displayName: 'Hana',
          },
        })),
      }),
    );
  }

  function passToBravo(socket: MockSocket, alpha: IGameSession) {
    const bravo = passPhaseActivation(alpha, 'player-1');
    act(() => {
      for (const [deliverySequence, event] of bravo.events.entries()) {
        if (deliverySequence >= alpha.events.length)
          socket.emit({
            kind: 'Event',
            matchId: 'match-1',
            ts,
            deliverySequence,
            event,
          });
      }
    });
  }

  it.each([
    { kind: 'Concede', side: 'player', proposalOnly: true },
    { kind: 'Concede', side: 'player', proposalNumber: 2 },
    { kind: 'DeclineConcede', side: 'player', proposalNumber: 2 },
  ] as const)(
    'counts pending $kind only on its board alongside ordinary orders (case $#)',
    (vote) => {
      const alpha = buildEventLog(true);
      const page = openPage(alpha.events);
      const socket = page.sockets[0];
      shareBoard(socket);
      const count = () =>
        page.result.current.clientLifecycle?.pendingIntentCount;
      act(() => page.result.current.sendIntent(vote));
      expect(count()).toBe(1);
      act(() => page.result.current.sendIntent({ kind: 'AdvancePhase' }));
      expect(count()).toBe(2);
      passToBravo(socket, alpha);
      expect(count()).toBe(1);
      const [privateOrder, ordinary] = page.orders();
      const ack = (id: string) =>
        act(() =>
          socket.emit({
            kind: 'IntentAck',
            ts,
            matchId: 'match-1',
            intentId: id,
          }),
        );
      ack(ordinary.intentId!);
      expect(count()).toBe(0);
      const before = page.result.current.clientLifecycle;
      ack(privateOrder.intentId!);
      expect(page.result.current.clientLifecycle).toEqual(before);
      expect(page.result.current.intentError).toBeNull();
      page.unmount();
    },
  );

  it.each([true, false])(
    'keeps a private stale refusal on its own board and resyncs (owner: %s)',
    (owner) => {
      const alpha = buildEventLog(true);
      const page = openPage(alpha.events);
      const socket = page.sockets[0];
      shareBoard(socket);
      act(() =>
        page.result.current.sendIntent({
          kind: 'Concede',
          side: 'player',
          proposalOnly: true,
        }),
      );
      const [order] = page.orders();
      if (!owner) passToBravo(socket, alpha);
      socket.sent.length = 0;
      act(() =>
        socket.emit({
          kind: 'Error',
          code: 'STALE_BRANCH',
          reason: 'resync-to-active-head',
          matchId: 'match-1',
          ts,
          intentId: order.intentId!,
          recoveryAction: 'resync-to-active-head',
        }),
      );
      expect(socket.sent.map((line) => JSON.parse(line).kind)).toEqual([
        'SessionJoin',
      ]);
      expect(page.result.current.clientLifecycle).toMatchObject({
        ready: false,
        pendingIntentCount: 0,
      });
      if (owner) {
        expect(page.result.current.projectionSignal).toMatchObject({
          code: 'STALE_BRANCH',
        });
        expect(page.result.current.intentError).toMatchObject({
          code: 'STALE_BRANCH',
          side: 'player',
        });
      } else {
        expect(page.result.current.projectionSignal).toBeNull();
        expect(page.result.current.intentError).toBeNull();
        expect(page.result.current.clientLifecycle?.backgroundRecovery).toBe(
          true,
        );
      }
      act(() => emitReplay(socket, []));
      expect(page.result.current.projectionSignal).toBeNull();
      expect(
        page.result.current.clientLifecycle?.backgroundRecovery,
      ).toBeUndefined();
      expect(page.result.current.clientLifecycle?.ready).toBe(true);
      expect(page.orders()).toEqual([]);
      if (!owner) {
        page.unmount();
        const original = openPage(alpha.events);
        shareBoard(original.sockets[0]);
        expect(original.result.current.intentError).toMatchObject({
          code: 'STALE_BRANCH',
          side: 'player',
        });
        original.unmount();
      } else page.unmount();
    },
  );

  it('shows pending concessions only to a verified seatless mission host', () => {
    for (const host of [undefined, 'pid_other', auth.playerId]) {
      sessionStorage.clear();
      const page = mountLifecycleSession(host);
      act(() => {
        emitReplay(page.sockets[0], buildEventLog().events);
        page.result.current.sendIntent({ kind: 'Concede', side: 'player' });
      });
      expect(page.result.current.clientLifecycle?.pendingIntentCount).toBe(
        host === auth.playerId ? 1 : 0,
      );
      page.unmount();
    }
  });

  it.each([
    { kind: 'Concede', side: 'opponent', proposalOnly: true },
    { kind: 'DeclineConcede', side: 'opponent' },
  ] as const)(
    'keeps a recovered $kind out of the other side’s queue and count',
    (vote) => {
      const page = openPage();
      act(() => {
        page.result.current.sendIntent(vote);
        page.result.current.sendIntent({ kind: 'AdvancePhase' });
      });
      const [privateOrder, publicOrder] = page.orders();
      page.unmount();

      const alpha = buildEventLog(true);
      const back = openPage(alpha.events);
      const socket = back.sockets[0];
      shareBoard(socket);
      act(() => {
        socket.emit({
          kind: 'OrderStatus',
          matchId: 'match-1',
          ts,
          intentId: privateOrder.intentId!,
          result: 'missed',
        });
        socket.emit({
          kind: 'OrderStatus',
          matchId: 'match-1',
          ts,
          intentId: publicOrder.intentId!,
          result: 'accepted',
        });
      });
      expect(back.result.current.intentError).toEqual({
        kind: IntentNoticeKind.LastOrderAccepted,
        order: 'End Phase',
      });
      act(() => back.result.current.clearIntentError());
      expect(back.result.current.intentError).toBeNull();
      passToBravo(socket, alpha);
      expect(back.result.current.intentError).toMatchObject({
        kind: IntentNoticeKind.LastOrderUnconfirmed,
        side: 'opponent',
      });
      act(() => back.result.current.clearIntentError());
      expect(back.result.current.intentError).toBeNull();
      back.unmount();
    },
  );

  it('does not hold a public recovery notice behind the other team’s unanswered vote', () => {
    const page = openPage();
    act(() => {
      page.result.current.sendIntent({
        kind: 'DeclineConcede',
        side: 'opponent',
        proposalNumber: 1,
      });
      page.result.current.sendIntent({ kind: 'AdvancePhase' });
    });
    const [vote, ordinary] = page.orders();
    page.unmount();
    const alpha = buildEventLog(true);
    const back = openPage(alpha.events);
    const socket = back.sockets[0];
    shareBoard(socket);
    const accept = (intentId: string) =>
      act(() =>
        socket.emit({
          kind: 'OrderStatus',
          ts,
          matchId: 'match-1',
          intentId,
          result: 'accepted',
        }),
      );
    accept(ordinary.intentId!);
    expect(back.result.current.intentError).toEqual({
      kind: IntentNoticeKind.LastOrderAccepted,
      order: 'End Phase',
    });
    act(() => back.result.current.clearIntentError());
    accept(vote.intentId!);
    expect(back.result.current.intentError).toBeNull();
    passToBravo(socket, alpha);
    expect(back.result.current.intentError).toMatchObject({
      kind: IntentNoticeKind.LastOrderAccepted,
      order: 'Decline Concession',
      side: 'opponent',
    });
    back.unmount();
  });

  it('keeps the private publication pending for its owner during retries and hides it across the handoff', () => {
    const alpha = buildEventLog(true);
    const page = openPage(alpha.events);
    const socket = page.sockets[0];
    shareBoard(socket);
    act(() =>
      page.result.current.sendIntent({
        kind: 'Concede',
        side: 'player',
        proposalNumber: 1,
      }),
    );
    const [original] = page.orders();
    act(() =>
      socket.emit({
        kind: 'Error',
        code: 'STORE_FAILURE',
        recoveryAction: 'retry-committed-order',
        matchId: 'match-1',
        ts,
        intentId: original.intentId!,
      }),
    );
    expect(page.result.current.clientLifecycle?.pendingIntentCount).toBe(1);
    passToBravo(socket, alpha);
    act(() => socket.emit({ kind: 'Heartbeat', matchId: 'match-1', ts }));
    expect(page.orders()).toEqual([original, original]);
    expect(page.result.current.clientLifecycle?.pendingIntentCount).toBe(0);
    expect(page.result.current.intentError).toBeNull();
    act(() =>
      socket.emit({
        kind: 'IntentAck',
        matchId: 'match-1',
        ts,
        intentId: original.intentId!,
      }),
    );
    act(() => socket.emit({ kind: 'Heartbeat', matchId: 'match-1', ts }));
    expect(page.orders()).toHaveLength(2);
    page.unmount();
  });

  it('keeps a late live refusal with its original side and leaves public refusals visible', () => {
    const alpha = buildEventLog(true);
    const page = openPage(alpha.events);
    const socket = page.sockets[0];
    shareBoard(socket);
    act(() =>
      page.result.current.sendIntent({
        kind: 'DeclineConcede',
        side: 'player',
      }),
    );
    const [vote] = page.orders();

    const refuse = (reason: string, intentId?: string) =>
      act(() =>
        socket.emit({
          kind: 'Error',
          code: 'INVALID_INTENT',
          matchId: 'match-1',
          ts,
          intentId,
          reason,
        }),
      );
    passToBravo(socket, alpha);
    refuse('The vote changed.', vote.intentId);
    expect(page.result.current.intentError).toBeNull();
    refuse('Public refusal');
    expect(page.result.current.intentError?.reason).toBe('Public refusal');
    act(() => page.result.current.clearIntentError());
    expect(page.result.current.intentError).toBeNull();
    page.unmount();
    const original = openPage(alpha.events);
    shareBoard(original.sockets[0]);
    expect(original.result.current.intentError).toMatchObject({
      side: 'player',
      reason: 'The vote changed.',
    });
    original.unmount();
  });

  it('tells after a reload what became of the order nobody had answered', () => {
    const page = openPage();
    act(() => page.result.current.sendIntent({ kind: 'AdvancePhase' }));
    const [order] = page.orders();
    page.unmount();

    const back = openPage();
    expect(back.orders()).toEqual([]);
    expect(back.result.current.intentError).toBeNull();
    act(() =>
      back.sockets[0].emit({
        kind: 'IntentAck',
        matchId: 'match-1',
        ts,
        intentId: order.intentId!,
      }),
    );
    expect(back.result.current.intentError).toEqual({
      kind: IntentNoticeKind.LastOrderAccepted,
      order: 'End Phase',
    });
    // Closed by the player, it is not told once more.
    act(() => back.result.current.clearIntentError());
    back.unmount();
    const again = openPage();
    expect(again.result.current.intentError).toBeNull();
    again.unmount();
  });

  it('lets the player read both answers after two orders lost their line', () => {
    const page = openPage();
    act(() => {
      page.result.current.sendIntent({ kind: 'AdvancePhase' });
      page.result.current.sendIntent({ kind: 'Pass', unitId: 'unit' });
    });
    const sent = page.orders();
    page.unmount();
    const back = openPage();
    act(() => {
      for (const order of sent)
        back.sockets[0].emit({
          kind: 'OrderStatus',
          matchId: 'match-1',
          ts,
          intentId: order.intentId!,
          result: 'missed',
        });
    });
    expect(back.result.current.intentError?.order).toBe('End Phase (1 of 2)');
    act(() => back.result.current.clearIntentError());
    expect(back.result.current.intentError?.order).toBe('Pass');
    act(() => back.result.current.clearIntentError());
    expect(back.result.current.intentError).toBeNull();
    back.unmount();
  });

  it('corrects an unconfirmed notice in place without moving or duplicating it', () => {
    const page = openPage();
    act(() => {
      page.result.current.sendIntent({ kind: 'AdvancePhase' });
      page.result.current.sendIntent({ kind: 'Pass', unitId: 'unit' });
    });
    const sent = page.orders();
    page.unmount();
    const back = openPage();
    const reply = (index: number, result: 'unconfirmed' | 'accepted') =>
      back.sockets[0].emit({
        kind: 'OrderStatus',
        matchId: 'match-1',
        ts,
        intentId: sent[index].intentId!,
        result,
      });
    act(() => {
      reply(0, 'unconfirmed');
      reply(1, 'accepted');
    });
    expect(back.result.current.intentError?.kind).toBe(
      IntentNoticeKind.LastOrderUnconfirmed,
    );
    act(() => {
      reply(0, 'accepted');
      reply(0, 'accepted');
    });
    expect(back.result.current.intentError).toMatchObject({
      kind: IntentNoticeKind.LastOrderAccepted,
      order: 'End Phase (1 of 2)',
    });
    act(() => back.result.current.clearIntentError());
    expect(back.result.current.intentError?.order).toBe('Pass');
    act(() => back.result.current.clearIntentError());
    expect(back.result.current.intentError).toBeNull();
    back.unmount();
  });

  it('still has the reason of a refusal that the reload swept away', () => {
    const page = openPage();
    act(() => page.result.current.sendIntent({ kind: 'AdvancePhase' }));
    const [order] = page.orders();
    act(() =>
      page.sockets[0].emit({
        kind: 'Error',
        matchId: 'match-1',
        ts,
        code: 'INVALID_INTENT',
        reason: 'It is not your turn.',
        intentId: order.intentId,
      }),
    );
    const refusal = { code: 'INVALID_INTENT', reason: 'It is not your turn.' };
    expect(page.result.current.intentError).toEqual(refusal);
    page.unmount();

    const back = openPage();
    expect(back.result.current.intentError).toEqual({
      ...refusal,
      order: 'End Phase',
    });
    // Dismiss this notice before giving another order.
    act(() => back.result.current.clearIntentError());
    act(() => {
      back.result.current.sendGameIntent(
        passActivationIntent('pid_host', 'unit-1'),
      );
    });
    expect(back.result.current.intentError).toBeNull();
    back.unmount();
  });
});

describe('useMultiplayerSession game surface', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });
  afterEach(() => {
    useGameplayStore.getState().reset();
    jest
      .mocked(appendEvent)
      .mockImplementation(
        jest.requireActual<typeof import('@/utils/gameplay/gameSessionEvents')>(
          '@/utils/gameplay/gameSessionEvents',
        ).appendEvent,
      );
  });

  it.each([
    new GameEventIdCollisionError('injected'),
    new GameEventSequenceError(0, 1),
  ])(
    'hosted reconnect and GM rewind do not append wire events even with $name armed',
    (error) => {
      const authoritative = buildEventLog();
      const wireIds = new Set(authoritative.events.map((event) => event.id));
      const actual = jest.requireActual<
        typeof import('@/utils/gameplay/gameSessionEvents')
      >('@/utils/gameplay/gameSessionEvents');
      const incomingAppend = jest.fn();
      jest.mocked(appendEvent).mockImplementation((session, event) => {
        if (wireIds.has(event.id)) {
          incomingAppend(event);
          throw error;
        }
        return actual.appendEvent(session, event);
      });
      const { result, sockets, unmount } = mountLifecycleSession();
      act(() => emitReplay(sockets[0], authoritative.events.slice(0, 2)));
      expect(result.current.mirrorSession).not.toBeNull();
      act(() => {
        sockets[0].emit({
          kind: 'ReplayStart',
          matchId: 'match-1',
          ts,
          fromSeq: 2,
          totalEvents: authoritative.events.length - 2,
        });
        sockets[0].emit({
          kind: 'ReplayChunk',
          matchId: 'match-1',
          ts,
          events: authoritative.events.slice(2),
          deliverySequences: authoritative.events
            .slice(2)
            .map((_event, index) => index + 2),
        });
        sockets[0].emit({
          kind: 'ReplayEnd',
          matchId: 'match-1',
          ts,
          toSeq: authoritative.events.length - 1,
        });
      });
      expect(result.current.mirrorSession?.currentState).toEqual(
        authoritative.currentState,
      );
      act(() => emitReplayStart(sockets[0], 2, { replacesStream: true }));
      expect(result.current.mirrorSession?.currentState).toEqual(
        authoritative.currentState,
      );
      act(() => emitReplayBody(sockets[0], authoritative.events.slice(0, 2)));
      expect(result.current.mirrorEvents).toHaveLength(2);
      expect(result.current.error).toBeNull();
      expect(incomingAppend).not.toHaveBeenCalled();
      unmount();
    },
  );

  it('builds a mirror session from the broadcast Event stream', async () => {
    const authoritative = buildEventLog();
    const sockets: MockSocket[] = [];
    const { result, unmount } = renderHook(() =>
      useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    );

    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].onopen?.({});
      // Drive the replay sequence so the client flips to `ready`, then
      // stream each engine event as a live `Event`.
      sockets[0].emit({
        kind: 'ReplayStart',
        matchId: 'match-1',
        ts,
        fromSeq: 0,
        totalEvents: 0,
      });
      sockets[0].emit({ kind: 'ReplayEnd', matchId: 'match-1', ts, toSeq: 0 });
      for (const event of authoritative.events) {
        sockets[0].emit({ kind: 'Event', matchId: 'match-1', ts, event });
      }
    });

    await waitFor(() => expect(result.current.mirrorSession).not.toBeNull());
    expect(result.current.mirrorSession?.currentState).toEqual(
      authoritative.currentState,
    );
    expect(result.current.mirrorEvents).toHaveLength(
      authoritative.events.length,
    );
    unmount();
  });

  it('shows a log that arrives in parts in one step, never half of it', () => {
    // The map counts the first log it draws as past, so a partial one would
    // make the rest of the history play as news.
    const authoritative = buildEventLog();
    const half = Math.floor(authoritative.events.length / 2);
    const sockets: MockSocket[] = [];
    const lengths: number[] = [];
    const { unmount } = renderHook(() => {
      const session = useMultiplayerSession(
        'ws://example.test/socket',
        'match-1',
        auth,
        {
          reconnect: false,
          socketFactory: () => {
            const socket = new MockSocket();
            sockets.push(socket);
            return socket;
          },
        },
      );
      lengths.push(session.mirrorEvents.length);
      return session;
    });
    act(() => sockets[0].onopen?.({}));
    act(() => emitReplayStart(sockets[0], authoritative.events.length));
    for (const [from, to] of [
      [0, half],
      [half, authoritative.events.length],
    ]) {
      act(() =>
        sockets[0].emit({
          kind: 'ReplayChunk',
          matchId: 'match-1',
          ts,
          events: authoritative.events.slice(from, to),
          deliverySequences: authoritative.events
            .slice(from, to)
            .map((_event, index) => from + index),
        } as IServerMessage),
      );
    }
    act(() =>
      sockets[0].emit({
        kind: 'ReplayEnd',
        matchId: 'match-1',
        ts,
        toSeq: authoritative.events.length - 1,
      } as IServerMessage),
    );
    expect(Array.from(new Set(lengths))).toEqual([
      0,
      authoritative.events.length,
    ]);
    unmount();
  });

  it('a replace-stream replay replaces the mirror instead of appending to it', async () => {
    // U22a: after a GM rewind the server replays the rebuilt, shorter
    // stream to the open socket, marked as replacing it. The mirror must
    // end on the rebuilt head, not keep the superseded events.
    const authoritative = buildEventLog();
    const prefix = authoritative.events.slice(0, 2);
    const prefixPhase = buildMirrorSession(prefix)?.currentState.phase;
    expect(prefixPhase).not.toBe(authoritative.currentState.phase);
    const sockets: MockSocket[] = [];
    const { result, unmount } = renderHook(() =>
      useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    );

    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].onopen?.({});
      emitReplay(sockets[0], authoritative.events);
    });
    await waitFor(() =>
      expect(result.current.mirrorEvents).toHaveLength(
        authoritative.events.length,
      ),
    );

    act(() => {
      emitReplayStart(sockets[0], prefix.length, { replacesStream: true });
    });
    // Between ReplayStart and the replayed body the surface still has
    // its mirror: an empty one would unmount everything rendered from it.
    expect(result.current.mirrorSession).not.toBeNull();
    expect(result.current.mirrorEvents).toHaveLength(
      authoritative.events.length,
    );

    act(() => {
      emitReplayBody(sockets[0], prefix);
    });

    await waitFor(() =>
      expect(result.current.mirrorEvents.map((event) => event.id)).toEqual(
        prefix.map((event) => event.id),
      ),
    );
    expect(result.current.mirrorSession?.currentState.phase).toBe(prefixPhase);

    // A phase press names the phase the player sees.
    act(() => {
      result.current.sendGameIntent({
        type: 'endPhase',
        payload: {},
        authorPeerId: 'player',
      });
    });
    const press = sockets[0].sent
      .map((raw) => JSON.parse(raw) as { kind: string; intent?: unknown })
      .find((frame) => frame.kind === 'Intent');
    expect(press?.intent).toEqual({
      kind: 'AdvancePhase',
      from: {
        turn: result.current.mirrorSession?.currentState.turn,
        phase: prefixPhase,
      },
    });
    unmount();
  });

  it('sendGameIntent forwards a mapped Intent envelope over the socket', async () => {
    const sockets: MockSocket[] = [];
    const { result, unmount } = renderHook(() =>
      useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    );

    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].onopen?.({});
    });

    let sent = false;
    act(() => {
      sent = result.current.sendGameIntent({
        type: 'endPhase',
        payload: {},
        authorPeerId: 'player',
      });
    });
    expect(sent).toBe(true);
    // The SessionJoin is the first frame; the Intent is the second.
    const intentFrame = sockets[0].sent
      .map((raw) => JSON.parse(raw) as { kind: string; intent?: unknown })
      .find((frame) => frame.kind === 'Intent');
    expect(intentFrame?.intent).toEqual({ kind: 'AdvancePhase' });
    unmount();
  });

  it('surfaces a server Error envelope as a non-fatal intentError', async () => {
    const sockets: MockSocket[] = [];
    const { result, unmount } = renderHook(() =>
      useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    );

    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].onopen?.({});
      sockets[0].emit({
        kind: 'Error',
        matchId: 'match-1',
        ts,
        code: 'INVALID_INTENT',
        reason: 'wrong phase',
      });
    });

    // Non-fatal: status stays connected, intentError carries the reason.
    expect(result.current.status).not.toBe('error');
    expect(result.current.intentError).toEqual({
      code: 'INVALID_INTENT',
      reason: 'wrong phase',
    });

    act(() => {
      result.current.clearIntentError();
    });
    expect(result.current.intentError).toBeNull();
    unmount();
  });

  it('captures the Close payload as closedInfo', async () => {
    const sockets: MockSocket[] = [];
    const { result, unmount } = renderHook(() =>
      useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
        reconnect: false,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    );

    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].onopen?.({});
      sockets[0].emit({
        kind: 'Close',
        matchId: 'match-1',
        ts,
        reason: 'Match closed',
      });
    });

    expect(result.current.status).toBe('closed');
    expect(result.current.closedInfo?.reason).toBe('Match closed');
    unmount();
  });
});

describe('useMultiplayerSession after a lost connection', () => {
  it('is connecting, not closed, and offers the button after the quick tries', () => {
    jest.useFakeTimers();
    try {
      const sockets: MockSocket[] = [];
      const { result, unmount } = renderHook(() =>
        useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
          socketFactory: () => {
            const socket = new MockSocket();
            sockets.push(socket);
            return socket;
          },
        }),
      );
      const drop = () => act(() => sockets[sockets.length - 1].onclose?.({}));
      const offered: boolean[] = [];
      for (let tries = 1; tries <= 4; tries += 1) {
        drop();
        expect(result.current.status).toBe('connecting');
        expect(result.current.closedInfo).toBeNull();
        offered.push(result.current.reconnectNow !== null);
        act(() => void jest.advanceTimersByTime(RECONNECT_MAX_MS));
        expect(sockets).toHaveLength(tries + 1);
      }
      expect(offered).toEqual([false, false, true, true]);

      drop();
      act(() => result.current.reconnectNow?.());
      expect(sockets).toHaveLength(6);
      unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('useMultiplayerSession host change', () => {
  const lobbyMessage: IServerMessage = {
    kind: 'LobbyUpdated',
    matchId: 'match-1',
    ts,
    status: 'active',
    hostPlayerId: 'pid_opp',
    seats: [
      {
        slotId: 'alpha-1',
        side: 'Alpha',
        seatNumber: 1,
        occupant: { playerId: 'pid_third', displayName: 'Theo' },
        kind: 'human',
        ready: true,
      },
    ],
  };

  function migrate(hostPlayerId: string, reason?: 'first-host-returned') {
    const view = mountLifecycleSession();
    act(() => view.sockets[0].emit(lobbyMessage));
    act(() =>
      view.sockets[0].emit({
        kind: 'HostMigrated',
        matchId: 'match-1',
        ts,
        previousHostPlayerId: 'pid_opp',
        hostPlayerId,
        reason,
      }),
    );
    return view;
  }

  it.each([
    ['pid_third', 'Theo is now the host.', undefined],
    ['pid_host', 'You are now the host.', undefined],
    ['pid_unseated', 'Another player is now the host.', undefined],
    [
      'pid_third',
      'Theo is back and is the host again.',
      'first-host-returned' as const,
    ],
    [
      'pid_host',
      'You are back and are the host again.',
      'first-host-returned' as const,
    ],
  ])('follows the new host %s: %s', (hostPlayerId, notice, reason) => {
    const { result, unmount } = migrate(hostPlayerId, reason);

    expect(result.current.lobbyState?.hostPlayerId).toBe(hostPlayerId);
    expect(result.current.intentError?.reason).toBe(notice);
    expect(result.current.events).toEqual([]);
    unmount();
  });
});
