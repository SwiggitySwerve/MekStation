/**
 * ServerMatchHost integration test.
 *
 * Drives the host with a mock socket set, asserts intent dispatch +
 * broadcast + store write-through. Uses the same `createMinimalGrid`
 * helper as the engine tests so we exercise a real `InteractiveSession`
 * boot rather than a stub.
 */

import type { IReconnectRequestEnvelope } from '@/lib/p2p/gameSessionEnvelope';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

// =============================================================================
// Test helpers
// =============================================================================

interface IRecordedSend {
  payload: string;
  parsed: { kind: string; matchId: string };
}

function makeMockSocket(): IMatchSocket & {
  sent: IRecordedSend[];
  closed: boolean;
} {
  const sent: IRecordedSend[] = [];
  let closed = false;
  return {
    send(data: string) {
      const parsed = JSON.parse(data) as { kind: string; matchId: string };
      sent.push({ payload: data, parsed });
    },
    close() {
      closed = true;
    },
    get readyState() {
      // 1 == OPEN in standard WebSocket spec
      return closed ? 3 : 1;
    },
    sent,
    get closed() {
      return closed;
    },
  } as IMatchSocket & { sent: IRecordedSend[]; closed: boolean };
}

async function makeHost(): Promise<{
  host: ServerMatchHost;
  store: InMemoryMatchStore;
}> {
  const store = new InMemoryMatchStore({ quiet: true });
  const matchId = 'match-test';
  const now = new Date().toISOString();
  await store.createMatch({
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });

  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [] as readonly IGameUnit[],
  });

  // Wait one microtask so the host's persistInitialEvents() has had a
  // chance to drain into the store.
  await Promise.resolve();
  await Promise.resolve();
  return { host, store };
}

function makeReconnectChannel() {
  return {
    broadcastRejection: jest.fn(),
    broadcastReconnectReject: jest.fn(),
    broadcastReplayStream: jest.fn(),
  };
}

function makeMatchMetadata(matchId: string) {
  return {
    matchId,
    hostPeerId: 'host-peer',
    guestPeerId: 'guest-peer',
    status: 'active' as const,
    lastActivity: '2026-04-30T00:00:00.000Z',
  };
}

// =============================================================================
// Tests
// =============================================================================

describe('ServerMatchHost', () => {
  it('persists initial GameCreated + GameStarted events on construction', async () => {
    const { host, store } = await makeHost();
    const events = await store.getEvents(host.matchId);
    const types = events.map((e) => e.type);
    expect(types).toContain(GameEventType.GameCreated);
    expect(types).toContain(GameEventType.GameStarted);
  });

  it('attachSocket + sendReplay sends ReplayStart, Chunk, End', async () => {
    const { host } = await makeHost();
    const socket = makeMockSocket();
    host.attachSocket(socket, 'p1');
    await host.sendReplay(socket);

    const kinds = socket.sent.map((s) => s.parsed.kind);
    expect(kinds[0]).toBe('ReplayStart');
    expect(kinds).toContain('ReplayEnd');
    // Should have at least one chunk for the initial events.
    expect(kinds).toContain('ReplayChunk');
  });

  it('getEventsFromSeq returns this host match history from an inclusive sequence', async () => {
    const { host } = await makeHost();

    const allEvents = await host.getEventsFromSeq(0);
    const tailEvents = await host.getEventsFromSeq(1);

    expect(allEvents.length).toBeGreaterThan(0);
    expect(tailEvents.every((event) => event.sequence >= 1)).toBe(true);
    expect(tailEvents.length).toBeLessThanOrEqual(allEvents.length);
  });

  it('handleSessionJoin rejects a reconnect request for a different match', async () => {
    const { host } = await makeHost();
    const socket = makeMockSocket();

    await host.handleSessionJoin(socket, 'p1', undefined, 'other-match');

    expect(socket.sent.length).toBe(1);
    const parsed = JSON.parse(socket.sent[0].payload) as {
      kind: string;
      code?: string;
      reason?: string;
    };
    expect(parsed.kind).toBe('Error');
    expect(parsed.code).toBe('UNKNOWN_MATCH');
    expect(parsed.reason).toBe('wrong-match');
  });

  it('answers original guest reconnect-request with replay-stream events newer than lastLocalSeq', async () => {
    const { host } = await makeHost();
    const channel = makeReconnectChannel();

    await host.handleReconnectRequest(
      {
        kind: 'reconnect-request',
        matchId: host.matchId,
        lastLocalSeq: 0,
        authorPeerId: 'guest-peer',
      } satisfies IReconnectRequestEnvelope,
      channel,
      {
        getMatchMetadata: jest
          .fn()
          .mockResolvedValue(makeMatchMetadata(host.matchId)),
      },
    );

    expect(channel.broadcastRejection).not.toHaveBeenCalled();
    expect(channel.broadcastReconnectReject).not.toHaveBeenCalled();
    expect(channel.broadcastReplayStream).toHaveBeenCalled();
    const streamedSequences: number[] = [];
    for (const [stream] of channel.broadcastReplayStream.mock.calls) {
      for (const event of stream.events as readonly IGameEvent[]) {
        streamedSequences.push(event.sequence);
      }
    }
    expect(streamedSequences.length).toBeGreaterThan(0);
    expect(streamedSequences.every((sequence) => sequence > 0)).toBe(true);
  });

  it('rejects a foreign reconnect-request with Match in progress', async () => {
    const { host } = await makeHost();
    const channel = makeReconnectChannel();

    await host.handleReconnectRequest(
      {
        kind: 'reconnect-request',
        matchId: host.matchId,
        lastLocalSeq: 0,
        authorPeerId: 'foreign-peer',
      } satisfies IReconnectRequestEnvelope,
      channel,
      {
        getMatchMetadata: jest
          .fn()
          .mockResolvedValue(makeMatchMetadata(host.matchId)),
      },
    );

    expect(channel.broadcastReplayStream).not.toHaveBeenCalled();
    expect(channel.broadcastRejection).not.toHaveBeenCalled();
    expect(channel.broadcastReconnectReject).toHaveBeenCalledWith({
      matchId: host.matchId,
      reason: 'Match in progress',
    });
  });

  it('handleIntent broadcasts new events to all sockets', async () => {
    const { host, store } = await makeHost();
    const a = makeMockSocket();
    const b = makeMockSocket();
    host.attachSocket(a, 'p1');
    host.attachSocket(b, 'p1');

    // Concede triggers GameEnded + outcome publish.
    const intent: IIntent = {
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'p1',
      intent: { kind: 'Concede', side: 'player' },
    };
    const broadcasts = await host.handleIntent(intent);

    // The engine should have produced at least one event (GameEnded).
    expect(broadcasts.length).toBeGreaterThan(0);
    const aKinds = a.sent.map((s) => s.parsed.kind);
    const bKinds = b.sent.map((s) => s.parsed.kind);
    expect(aKinds).toContain('Event');
    expect(bKinds).toContain('Event');

    // Store now contains a GameEnded.
    const events = await store.getEvents(host.matchId);
    expect(events.some((e) => e.type === GameEventType.GameEnded)).toBe(true);
  });

  it('detachSocket removes the socket and stops broadcasting to it', async () => {
    const { host } = await makeHost();
    const a = makeMockSocket();
    const b = makeMockSocket();
    host.attachSocket(a, 'p1');
    host.attachSocket(b, 'p1');
    expect(host.socketCount()).toBe(2);

    host.detachSocket(a);
    expect(host.socketCount()).toBe(1);

    await host.handleIntent({
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'p1',
      intent: { kind: 'Concede', side: GameSide.Player },
    });

    const aBroadcasts = a.sent.filter((s) => s.parsed.kind === 'Event');
    const bBroadcasts = b.sent.filter((s) => s.parsed.kind === 'Event');
    expect(aBroadcasts.length).toBe(0);
    expect(bBroadcasts.length).toBeGreaterThan(0);
  });

  it('closeMatch terminates the host and the store', async () => {
    const { host, store } = await makeHost();
    const socket = makeMockSocket();
    host.attachSocket(socket, 'p1');
    await host.closeMatch();
    expect(host.isClosed()).toBe(true);
    const meta = await store.getMatchMeta(host.matchId);
    expect(meta.status).toBe('completed');
    expect(host.socketCount()).toBe(0);
    // The socket should have received a Close envelope.
    const kinds = socket.sent.map((s) => s.parsed.kind);
    expect(kinds).toContain('Close');
  });

  it('rejects intents after match is closed with UNKNOWN_MATCH error', async () => {
    const { host } = await makeHost();
    await host.closeMatch();
    const broadcasts = await host.handleIntent({
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'p1',
      intent: { kind: 'AdvancePhase' },
    });
    expect(broadcasts.length).toBe(1);
    expect(broadcasts[0].kind).toBe('Error');
    if (broadcasts[0].kind === 'Error') {
      expect(broadcasts[0].code).toBe('UNKNOWN_MATCH');
    }
  });
});
