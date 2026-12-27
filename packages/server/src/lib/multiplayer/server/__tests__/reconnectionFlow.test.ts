/**
 * A real `ServerMatchHost` and a lost connection: an active match pauses until
 * the player returns or gives way (the host marks the seat, or a side concedes).
 */

import { setImmediate as flushDrop } from 'node:timers/promises';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  nowIso,
  RECONNECT_GRACE_MS,
  type IIntent,
} from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { openActiveDuel } from './activeDuel.test-helpers';
import { fakeTimeouts } from './coopUnitControl.test-helpers';
import { raceMetaWrites } from './matchMetaRace.test-helpers';
import { RecordingSocket } from './recordingSocket.test-helpers';

const makeActiveHost = () =>
  openActiveDuel(
    'match-reconnect',
    { playerId: 'pid_opp', displayName: 'Opp' },
    5,
    { playerUnits: [], opponentUnits: [], gameUnits: [] },
  );

// =============================================================================
// Tests
// =============================================================================

describe('Reconnection Flow (Wave 4)', () => {
  it('marks seat pending + broadcasts MatchPaused when a human seat socket drops', async () => {
    const { host } = await makeActiveHost();
    const hostSock = new RecordingSocket();
    const oppSock = new RecordingSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');

    // Opponent drops.
    host.detachSocket(oppSock);
    // The pending-mark path is async (meta lookup). Flush microtasks.
    await flushDrop();

    expect(host.isPausedForReconnect()).toBe(true);
    expect(host.getAwaitedSlotsForTests()).toEqual(['bravo-1']);

    // MatchPaused went out to the remaining socket (host).
    const pausedMsgs = hostSock.frames.filter((s) => s.kind === 'MatchPaused');
    expect(pausedMsgs.length).toBeGreaterThan(0);
    expect(pausedMsgs[0]).toMatchObject({
      kind: 'MatchPaused',
      pendingSlots: ['bravo-1'],
      reason: 'peer-pending',
    });
    // It waits without a time.
    expect(pausedMsgs[0]).not.toHaveProperty('graceRemainingMs');
    expect(pausedMsgs[0]).not.toHaveProperty('pendingExpiresAtMs');
  });

  it('reconnect via handleSessionJoin streams events > lastSeq and resumes', async () => {
    const { host, matchId } = await makeActiveHost();
    const hostSock = new RecordingSocket();
    const oppSock = new RecordingSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');
    // Capture the initial highest seq the opponent "saw" before drop.
    const initialSeqBeforeDrop = host.highestSeq();

    // Drop opponent.
    host.detachSocket(oppSock);
    await flushDrop();
    expect(host.isPausedForReconnect()).toBe(true);

    // Opponent reconnects.
    const oppSock2 = new RecordingSocket();
    host.attachSocket(oppSock2, 'pid_opp');
    await host.handleSessionJoin(
      oppSock2,
      'pid_opp',
      initialSeqBeforeDrop,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    // Flush any async meta reads inside handleSessionJoin.
    await Promise.resolve();

    // The reconnecting socket should have received ReplayStart + at
    // least one ReplayChunk + ReplayEnd, in that order.
    const kinds = oppSock2.frames.map((s) => s.kind);
    const startIdx = kinds.indexOf('ReplayStart');
    const endIdx = kinds.indexOf('ReplayEnd');
    expect(startIdx).toBeGreaterThanOrEqual(0);
    expect(endIdx).toBeGreaterThan(startIdx);
    // A ReplayChunk must appear between start and end.
    expect(kinds.slice(startIdx, endIdx)).toContain('ReplayChunk');

    // Host socket should have received MatchResumed on the reconnect.
    const resumedOnHost = hostSock.frames.filter(
      (s) => s.kind === 'MatchResumed',
    );
    expect(resumedOnHost.length).toBeGreaterThan(0);
    expect(host.isPausedForReconnect()).toBe(false);
    expect(host.getAwaitedSlotsForTests().length).toBe(0);

    oppSock2.frames.length = 0;
    const afterResume = await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'AdvancePhase' },
    } as IIntent);
    expect(afterResume.some((message) => message.kind === 'Event')).toBe(true);
    expect(oppSock2.frames.some((frame) => frame.kind === 'Event')).toBe(true);
  });

  it('MarkSeatAi ends the wait, keeps the seat and broadcasts MatchResumed', async () => {
    const { host, matchId, store } = await makeActiveHost();
    fakeTimeouts();
    const hostSock = new RecordingSocket();
    const oppSock = new RecordingSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');
    host.detachSocket(oppSock);
    await flushDrop();
    // Until then the player may still come back.
    jest.advanceTimersByTime(20_000);
    await flushDrop();

    hostSock.frames.length = 0;
    const markAi: IIntent = {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'MarkSeatAi', slotId: 'bravo-1' },
    };
    const out = await host.handleIntent(markAi);
    // LobbyUpdated + MatchResumed should both have been broadcast.
    const kinds = out.map((b) => b.kind);
    expect(kinds).toContain('LobbyUpdated');
    // The resume happens post-broadcast via maybeResume, which goes
    // through the socket directly (not into the returned broadcasts),
    // so also verify on the host socket.
    const resumed = hostSock.frames.find((s) => s.kind === 'MatchResumed');
    expect(resumed).toBeDefined();

    // The seat is still its player's.
    const meta = await store.getMatchMeta(matchId);
    const seat = (meta.seats ?? []).find((s) => s.slotId === 'bravo-1');
    expect(seat).toMatchObject({
      kind: 'human',
      occupant: { playerId: 'pid_opp' },
    });
    expect(host.isPausedForReconnect()).toBe(false);
  });

  it.each([
    'connected',
    'empty',
    'ai',
    'spectator',
    'wrong-slot',
    'completed',
  ] as const)(
    'MarkSeatAi rejects %s targets without changing seats or clearing pending',
    async (scenario) => {
      const { host, store, matchId } = await makeActiveHost();
      host.attachSocket(new RecordingSocket(), 'pid_host');
      const opponent = new RecordingSocket();
      host.attachSocket(opponent, 'pid_opp');
      if (scenario !== 'connected') {
        host.detachSocket(opponent);
        await flushDrop();
      }
      const meta = await store.getMatchMeta(matchId);
      const seats =
        scenario === 'spectator'
          ? addSpectatorSeat(meta.seats ?? [], {
              playerId: 'watcher',
              displayName: 'Watcher',
            })
          : meta.seats?.map((seat) =>
              seat.slotId !== 'bravo-1'
                ? seat
                : {
                    ...seat,
                    ...(scenario === 'empty' ? { occupant: null } : {}),
                    ...(scenario === 'ai' ? { kind: 'ai' as const } : {}),
                    ...(scenario === 'wrong-slot' ? { slotId: 'bravo-2' } : {}),
                  },
            );
      await store.updateMatchMeta(matchId, {
        seats,
        // An active match never returns to lobby; the lobby refusal is
        // pinned on the intent table in matchIntentKinds.test.ts.
        status: scenario === 'completed' ? 'completed' : 'active',
      });
      const before = await store.getMatchMeta(matchId);
      const pending = host.getAwaitedSlotsForTests();
      const events = await store.getEvents(matchId);
      expect(
        await host.handleIntent({
          kind: 'Intent',
          matchId,
          playerId: 'pid_host',
          ts: nowIso(),
          intentId: 'mark-refusal',
          intent: {
            kind: 'MarkSeatAi',
            slotId:
              scenario === 'spectator'
                ? 'spectator-1'
                : scenario === 'wrong-slot'
                  ? 'bravo-2'
                  : 'bravo-1',
          },
        }),
      ).toEqual([
        expect.objectContaining({
          kind: 'Error',
          code: 'INVALID_INTENT',
          intentId: 'mark-refusal',
        }),
      ]);
      expect(await store.getMatchMeta(matchId)).toEqual(before);
      expect(await store.getEvents(matchId)).toEqual(events);
      expect(host.getAwaitedSlotsForTests()).toEqual(pending);
      await host.closeMatch();
    },
  );

  it('MarkSeatAi still takes effect when a concurrent write forces a retry', async () => {
    const { host, matchId, store } = await makeActiveHost();
    fakeTimeouts();
    const hostSock = new RecordingSocket();
    const oppSock = new RecordingSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');
    host.detachSocket(oppSock);
    await flushDrop();
    // Until then the player may still come back.
    jest.advanceTimersByTime(20_000);
    await flushDrop();
    const race = raceMetaWrites(store, matchId, (fresh) => ({
      layout: fresh.layout,
    }));

    const out = await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'MarkSeatAi', slotId: 'bravo-1' },
    });

    expect(race.fired()).toBe(1);
    expect(out.map((frame) => frame.kind)).toContain('LobbyUpdated');
    expect((await store.getMatchMeta(matchId)).away).toBeUndefined();
    expect(host.getAwaitedSlotsForTests()).toEqual([]);
    expect(host.isPausedForReconnect()).toBe(false);
  });

  it('MarkSeatAi for a seat nobody waits for is refused', async () => {
    const { host, matchId } = await makeActiveHost();
    const hostSock = new RecordingSocket();
    host.attachSocket(hostSock, 'pid_host');

    const badIntent: IIntent = {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_opp',
      intent: { kind: 'MarkSeatAi', slotId: 'alpha-1' },
    };
    const out = await host.handleIntent(badIntent);
    expect(out.find((b) => b.kind === 'Error')).toMatchObject({
      code: 'INVALID_INTENT',
    });
  });

  it('closeMatch clears every wait', async () => {
    const { host } = await makeActiveHost();
    const hostSock = new RecordingSocket();
    const oppSock = new RecordingSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');
    host.detachSocket(oppSock);
    await flushDrop();
    expect(host.getAwaitedSlotsForTests().length).toBe(1);

    await host.closeMatch();
    expect(host.getAwaitedSlotsForTests().length).toBe(0);
    expect(host.isClosed()).toBe(true);
  });

  it('does not pause on drop if match is still in lobby', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const matchId = 'match-lobby-drop';
    const now = new Date().toISOString();
    await store.createMatch({
      matchId,
      hostPlayerId: 'pid_host',
      playerIds: ['pid_host'],
      sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
      status: 'lobby',
      createdAt: now,
      updatedAt: now,
      config: { mapRadius: 4, turnLimit: 5 },
      layout: '1v1',
      seats: defaultSeats('1v1').map((s) =>
        s.slotId === 'alpha-1'
          ? {
              ...s,
              occupant: { playerId: 'pid_host', displayName: 'Host' },
            }
          : s,
      ),
    });
    const host = ServerMatchHost.create(matchId, store, {
      mapRadius: 4,
      turnLimit: 5,
      random: new SeededRandom(1),
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [] as readonly IGameUnit[],
    });
    await host.whenOpeningSaved();

    const sock = new RecordingSocket();
    host.attachSocket(sock, 'pid_host');
    host.detachSocket(sock);
    await flushDrop();

    expect(host.isPausedForReconnect()).toBe(false);
    expect(host.getAwaitedSlotsForTests().length).toBe(0);
  });
});

describe('M-H3 pause snapshots and forfeit exits', () => {
  async function pausedForOpponent() {
    const active = await makeActiveHost();
    const hostSock = new RecordingSocket();
    const oppSock = new RecordingSocket();
    active.host.attachSocket(hostSock, 'pid_host');
    active.host.attachSocket(oppSock, 'pid_opp');
    active.host.detachSocket(oppSock);
    await flushDrop();
    expect(active.host.isPausedForReconnect()).toBe(true);
    return { ...active, hostSock };
  }

  function kindsOf(sock: RecordingSocket): string[] {
    return sock.frames.map((s) => s.kind);
  }

  it('sends a rejoining player the pause snapshot after replay and lobby frames', async () => {
    const { host } = await pausedForOpponent();
    const rejoined = new RecordingSocket();
    host.attachSocket(rejoined, 'pid_host');
    await host.handleSessionJoin(
      rejoined,
      'pid_host',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    const kinds = kindsOf(rejoined);
    const paused = kinds.lastIndexOf('MatchPaused');
    expect(paused).toBeGreaterThan(kinds.indexOf('ReplayEnd'));
    expect(paused).toBeGreaterThan(kinds.indexOf('LobbyUpdated'));
    expect(kinds).not.toContain('MatchResumed');
    expect(rejoined.frames[paused]).toMatchObject({
      reason: 'peer-pending',
      pendingSlots: ['bravo-1'],
    });
    await host.closeMatch();
  });

  it('sends a joining spectator the pause snapshot', async () => {
    const { host, store, matchId } = await pausedForOpponent();
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: addSpectatorSeat(meta.seats ?? [], {
        playerId: 'watcher',
        displayName: 'Watcher',
      }),
    });
    const watcher = new RecordingSocket();
    host.attachSocket(watcher, 'watcher');
    await host.handleSessionJoin(
      watcher,
      'watcher',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(watcher.frames.find((s) => s.kind === 'MatchPaused')).toMatchObject({
      reason: 'peer-pending',
      pendingSlots: ['bravo-1'],
    });
    expect(host.isPausedForReconnect()).toBe(true);
    await host.closeMatch();
  });

  it('broadcasts MatchResumed when a player concedes a paused match', async () => {
    const { host, matchId, hostSock } = await pausedForOpponent();
    hostSock.frames.length = 0;
    await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'Concede', side: 'player' },
    });
    expect(kindsOf(hostSock)).toContain('MatchResumed');
    expect(host.isPausedForReconnect()).toBe(false);
  });

  it('keeps the match paused when a non-host forfeit is refused', async () => {
    const { host, matchId, store, hostSock } = await pausedForOpponent();
    hostSock.frames.length = 0;
    const refused = await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_opp',
      intent: { kind: 'ForfeitMatch' },
    });
    expect(refused).toEqual([
      expect.objectContaining({ kind: 'Error', code: 'AUTH_REJECTED' }),
    ]);
    expect(host.isPausedForReconnect()).toBe(true);
    expect(kindsOf(hostSock)).not.toContain('MatchResumed');
    const events = await store.getEvents(matchId);
    const advance = await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'AdvancePhase' },
    });
    expect(advance).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'MATCH_PAUSED',
        reason: 'Match is paused.',
      }),
    ]);
    expect(await store.getEvents(matchId)).toEqual(events);
    await host.closeMatch();
  });
});
