import { EventEmitter } from 'node:events';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { HEARTBEAT_TIMEOUT_MS } from '@/types/multiplayer/Protocol';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';

const ts = '2026-11-10T00:00:00.000Z';
const matchId = 'reader-compat';
const reason = 'reload-required: Reload this tab to join this match.';

/** Full serialized socket path through binder + real host, no app server. */
class WireSocket extends EventEmitter {
  readonly sent: IServerMessage[] = [];
  readonly trace: string[] = [];
  readyState = 1;
  send(data: string): void {
    const message = JSON.parse(data) as IServerMessage;
    this.sent.push(message);
    this.trace.push(message.kind);
  }
  close(): void {
    if (this.readyState === 3) return;
    this.trace.push('socket-close');
    this.readyState = 3;
    this.emit('close');
  }
  inbound(message: unknown): void {
    this.emit('message', JSON.stringify(message));
  }
}

async function fixture(
  version: number | undefined,
  status: 'active' | 'lobby' = 'active',
) {
  const store = new InMemoryMatchStore({ quiet: true });
  const seats = defaultSeats('1v1').map((seat, index) =>
    index === 0
      ? { ...seat, occupant: { playerId: 'host', displayName: 'Host' } }
      : seat,
  );
  await store.createMatch({
    matchId,
    hostPlayerId: 'host',
    playerIds: ['host'],
    sideAssignments: [{ playerId: 'host', side: 'player' }],
    status,
    createdAt: ts,
    updatedAt: ts,
    config: { mapRadius: 3, turnLimit: 1 },
    seats,
    layout: '1v1',
  });
  const session = new InteractiveSession(
    3,
    1,
    new SeededRandom(1),
    createMinimalGrid(3),
    [],
    [],
    [],
  );
  const original = session.getSession();
  const events = original.events.map((event) => {
    const payload: Record<string, unknown> = { ...event.payload };
    if (event.type === GameEventType.GameCreated && version !== undefined)
      payload.replayFidelityVersion = version;
    return { ...event, gameId: matchId, payload };
  });
  for (const event of events) await store.appendEvent(matchId, event);
  jest.spyOn(session, 'getSession').mockReturnValue({ ...original, events });
  const host = new ServerMatchHost(matchId, store, session, undefined, {
    recovered: true,
  });
  const socket = new WireSocket();
  const originalDetach = host.detachSocket;
  const detached = jest.spyOn(host, 'detachSocket').mockImplementation((s) => {
    socket.trace.push('detach');
    originalDetach(s);
  });
  return { host, socket, store, seats, detached };
}

async function join(
  f: Awaited<ReturnType<typeof fixture>>,
  capability?: unknown,
  extra: Record<string, unknown> = {},
) {
  const joined = jest.spyOn(f.host, 'handleSessionJoin');
  await bindMultiplayerSocketConnection({
    socket: f.socket,
    matchId,
    verifiedPlayerId: 'host',
    registry: { getOrCreate: async () => f.host },
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
  });
  f.socket.inbound({
    kind: 'SessionJoin',
    matchId,
    ts,
    playerId: 'host',
    token: 'verified-upgrade-token',
    ...(capability === undefined
      ? {}
      : { replayFidelityReaderMaxVersion: capability }),
    ...extra,
  });
  // Drain the socket adapter's promise chain without timers or servers.
  for (let i = 0; i < 100; i += 1) await Promise.resolve();
  return joined;
}

describe('reader capability over the serialized socket and real host', () => {
  afterEach(() => jest.restoreAllMocks());

  it('keeps an authenticated socket out of live fan-out until its reader is admitted', async () => {
    const f = await fixture(2);
    try {
      await bindMultiplayerSocketConnection({
        socket: f.socket,
        matchId,
        verifiedPlayerId: 'host',
        registry: { getOrCreate: async () => f.host },
        logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      });
      expect(f.host.socketCount()).toBe(0);
      f.socket.inbound({
        kind: 'SessionJoin',
        matchId,
        ts,
        playerId: 'host',
        token: 'verified-upgrade-token',
      });
      for (let i = 0; i < 100; i += 1) await Promise.resolve();
      expect(f.host.socketCount()).toBe(0);
      expect(f.socket.sent.map((frame) => frame.kind)).toEqual([
        'LobbyUpdated',
        'Error',
        'Close',
      ]);
    } finally {
      await f.host.closeMatch();
    }
  });

  it('closes a pending reader that never sends SessionJoin', async () => {
    jest.useFakeTimers();
    const f = await fixture(2);
    try {
      await bindMultiplayerSocketConnection({
        socket: f.socket,
        matchId,
        verifiedPlayerId: 'host',
        registry: { getOrCreate: async () => f.host },
        logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      });
      expect(f.socket.sent).toEqual([]);
      jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
      expect(f.socket.sent).toEqual([
        expect.objectContaining({
          kind: 'Error',
          code: 'PROTOCOL_VIOLATION',
          reason: 'Invalid protocol message.',
        }),
        expect.objectContaining({
          kind: 'Close',
          code: 'PROTOCOL_VIOLATION',
          reason: 'session-join-timeout',
        }),
      ]);
      expect(f.socket.readyState).toBe(3);
      expect(f.host.socketCount()).toBe(0);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      await f.host.closeMatch();
      jest.useRealTimers();
    }
  });

  it.each([undefined, 1])(
    'sends real active baseline, Error, Close, then detach for reader %s',
    async (maximum) => {
      const f = await fixture(2);
      try {
        await join(f, maximum, { lastSeq: 99 });
        expect(f.socket.sent.map((message) => message.kind)).toEqual([
          'LobbyUpdated',
          'Error',
          'Close',
        ]);
        expect(f.socket.sent[0]).toMatchObject({
          status: 'active',
          hostPlayerId: 'host',
          seats: f.seats,
        });
        expect(f.socket.sent[1]).toMatchObject({
          code: 'PROTOCOL_VIOLATION',
          reason,
        });
        expect(f.socket.sent[2]).toMatchObject({
          code: 'PROTOCOL_VIOLATION',
          reason,
        });
        expect(f.socket.trace.indexOf('detach')).toBeGreaterThan(
          f.socket.trace.indexOf('Close'),
        );
        expect(f.socket.readyState).toBe(3);
      } finally {
        await f.host.closeMatch();
      }
    },
  );

  it.each([2, 3])(
    'forwards reader maximum %s and accepts version 2',
    async (maximum) => {
      const f = await fixture(2);
      try {
        const joined = await join(f, maximum);
        expect(joined).toHaveBeenCalledWith(
          f.socket,
          'host',
          undefined,
          matchId,
          undefined,
          maximum,
        );
        expect(f.socket.sent.map((message) => message.kind)).toContain(
          'ReplayChunk',
        );
        expect(f.socket.sent.some((message) => message.kind === 'Error')).toBe(
          false,
        );
        expect(f.host.socketCount()).toBe(1);
      } finally {
        await f.host.closeMatch();
      }
    },
  );

  it.each([undefined, 1])(
    'keeps version %s joinable with an absent capability',
    async (version) => {
      const f = await fixture(version);
      try {
        await join(f);
        expect(f.socket.sent[0].kind).toBe('ReplayStart');
      } finally {
        await f.host.closeMatch();
      }
    },
  );

  it.each([0, -1, 1.5, '2', null, Number.MAX_SAFE_INTEGER + 1])(
    'validates malformed wire capability %s before host dispatch',
    async (maximum) => {
      const f = await fixture(1);
      try {
        const joined = await join(f, maximum);
        expect(joined).not.toHaveBeenCalled();
        expect(f.socket.sent).toEqual([
          expect.objectContaining({ kind: 'Error', code: 'BAD_ENVELOPE' }),
        ]);
      } finally {
        await f.host.closeMatch();
      }
    },
  );

  it('authenticates the SessionJoin identity before compatibility disclosure', async () => {
    const f = await fixture(2);
    try {
      const joined = await join(f, 1, { playerId: 'outsider' });
      expect(joined).not.toHaveBeenCalled();
      expect(f.socket.sent).toEqual([
        expect.objectContaining({ kind: 'Error', code: 'AUTH_REJECTED' }),
        expect.objectContaining({ kind: 'Close', code: 'AUTH_REJECTED' }),
      ]);
      expect(JSON.stringify(f.socket.sent)).not.toContain('reload-required');
    } finally {
      await f.host.closeMatch();
    }
  });

  it('rechecks membership before compatibility disclosure', async () => {
    const f = await fixture(2);
    try {
      await f.host.handleSessionJoin(f.socket, 'outsider');
      expect(f.socket.sent).toEqual([
        expect.objectContaining({ kind: 'Close', code: 'AUTH_REJECTED' }),
      ]);
      expect(JSON.stringify(f.socket.sent)).not.toContain('reload-required');
    } finally {
      await f.host.closeMatch();
    }
  });

  it('does not fabricate active metadata for a pre-launch incompatible reader', async () => {
    const f = await fixture(2, 'lobby');
    try {
      await join(f);
      expect(f.socket.sent.map((message) => message.kind)).toEqual([
        'LobbyUpdated',
        'Error',
        'Close',
      ]);
      expect(f.socket.sent[0]).toMatchObject({ status: 'lobby' });
    } finally {
      await f.host.closeMatch();
    }
  });

  it('refuses a future seed even when the host reader maximum is lower', async () => {
    const f = await fixture(3);
    try {
      await join(f, 2);
      expect(f.socket.sent.map((message) => message.kind)).toEqual([
        'LobbyUpdated',
        'Error',
        'Close',
      ]);
    } finally {
      await f.host.closeMatch();
    }
  });
});
