import { EventEmitter } from 'node:events';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { rulesFingerprint } from '@/constants/appVersion';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import {
  MAX_VIEWER_UNACKED,
  type ViewerDeliveryCursors,
} from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { HEARTBEAT_TIMEOUT_MS } from '@/types/multiplayer/Protocol';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';

const ts = '2026-11-10T00:00:00.000Z';
const matchId = 'reader-compat';
const reason = 'reload-required: Reload this tab to open this match.';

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
  const seeded = (seed: number | undefined) =>
    original.events.map((event) => {
      const payload: Record<string, unknown> = { ...event.payload };
      if (event.type === GameEventType.GameCreated) {
        delete payload.replayFidelityVersion;
        if (seed !== undefined) payload.replayFidelityVersion = seed;
      }
      return { ...event, gameId: matchId, payload };
    });
  const events = seeded(version);
  for (const event of events) await store.appendEvent(matchId, event);
  const getSession = jest
    .spyOn(session, 'getSession')
    .mockReturnValue({ ...original, events });
  /** The session the host replays from now carries this seed version. */
  const reseed = (seed: number) =>
    getSession.mockReturnValue({ ...original, events: seeded(seed) });
  const host = new ServerMatchHost(matchId, store, session, undefined, {
    recovered: true,
  });
  const socket = new WireSocket();
  const originalDetach = host.detachSocket;
  const detached = jest.spyOn(host, 'detachSocket').mockImplementation((s) => {
    socket.trace.push('detach');
    originalDetach(s);
  });
  return { host, socket, store, seats, detached, reseed };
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
    rulesFingerprint: rulesFingerprint(),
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
          undefined, // The client has no previous stream generation.
          rulesFingerprint() ?? '', // A test run has none; the socket says so.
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

  describe('in a build that knows its rules', () => {
    const own = process.env.NEXT_PUBLIC_RULES_FINGERPRINT;
    beforeEach(() => {
      process.env.NEXT_PUBLIC_RULES_FINGERPRINT = 'rules-of-the-host';
    });
    afterEach(() => {
      if (own === undefined) delete process.env.NEXT_PUBLIC_RULES_FINGERPRINT;
      else process.env.NEXT_PUBLIC_RULES_FINGERPRINT = own;
    });

    it.each(['other-rules', undefined])(
      'tells a client that names %s before any part of the game',
      async (rulesFingerprint) => {
        const f = await fixture(2);
        try {
          await join(f, 4, { rulesFingerprint });
          expect(f.socket.sent.map((message) => message.kind)).toEqual([
            'LobbyUpdated',
            'Error',
            'Close',
          ]);
          expect(f.socket.sent[1]).toMatchObject({
            code: 'PROTOCOL_VIOLATION',
            reason,
          });
          expect(f.host.socketCount()).toBe(0);
        } finally {
          await f.host.closeMatch();
        }
      },
    );

    it.each(['rules-of-the-host'])(
      'admits a client that names %s',
      async (rulesFingerprint) => {
        const f = await fixture(2);
        try {
          await join(f, 4, { rulesFingerprint });
          expect(f.socket.sent.map((message) => message.kind)).toContain(
            'ReplayChunk',
          );
          expect(f.host.socketCount()).toBe(1);
        } finally {
          await f.host.closeMatch();
        }
      },
    );
  });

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

/** Drain the host's async replay and queue tails without timers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 200; i += 1) await Promise.resolve();
}

/** What a committed GM rewind runs once its rebuild finishes. */
function rewindFanOut(host: ServerMatchHost): Promise<void> {
  return (
    host as unknown as {
      replayRebuiltStreamToAttachedViewers: () => Promise<void>;
    }
  ).replayRebuiltStreamToAttachedViewers();
}

function kinds(frames: readonly IServerMessage[]): string[] {
  return frames.map((frame) => frame.kind);
}

describe('reader maximum on re-replays to an attached socket', () => {
  afterEach(() => jest.restoreAllMocks());

  it('a GM rewind inside the join window replays a reader-2 socket as reader 2', async () => {
    const f = await fixture(2);
    try {
      const original = f.store.getMatchMeta.bind(f.store);
      let fired = false;
      jest.spyOn(f.store, 'getMatchMeta').mockImplementation(async (id) => {
        // The join's post-replay read: attached, but the join has not returned.
        if (!fired && f.host.socketCount() === 1) {
          fired = true;
          await rewindFanOut(f.host);
        }
        return original(id);
      });
      await join(f, 2);
      await settle();
      expect(fired).toBe(true);
      expect(kinds(f.socket.sent)).not.toContain('Error');
      expect(
        f.socket.sent.filter((frame) => frame.kind === 'ReplayStart'),
      ).toHaveLength(2);
      expect(f.host.socketCount()).toBe(1);
      expect(f.socket.readyState).toBe(1);
    } finally {
      await f.host.closeMatch();
    }
  });

  it('a GM rewind after the join replays a reader-2 socket as reader 2', async () => {
    const f = await fixture(2);
    try {
      await join(f, 2);
      const before = f.socket.sent.length;
      await rewindFanOut(f.host);
      await settle();
      const rewound = f.socket.sent.slice(before);
      expect(rewound[0]).toMatchObject({
        kind: 'ReplayStart',
        replacesStream: true,
      });
      expect(kinds(rewound)).toContain('ReplayChunk');
      expect(kinds(rewound)).not.toContain('Error');
      expect(f.host.socketCount()).toBe(1);
      expect(f.socket.readyState).toBe(1);
    } finally {
      await f.host.closeMatch();
    }
  });

  it('an isolation recovery replays a reader-2 socket as reader 2', async () => {
    const f = await fixture(2);
    try {
      await join(f, 2);
      // The live broadcast's own cursor calls: frames issued without acks
      // trip the unacked bound, and the next live frame is refused.
      const cursors = (
        f.host as unknown as { deliveryCursors: ViewerDeliveryCursors }
      ).deliveryCursors;
      while (cursors.unacked('host') < MAX_VIEWER_UNACKED)
        cursors.assign('host', null);
      expect(cursors.admit('host', 0)).toBe(false);
      expect(cursors.isIsolated('host')).toBe(true);
      const before = f.socket.sent.length;
      await f.host.handleDeliveryAck('host', cursors.issued('host') - 1);
      await settle();
      const recovered = f.socket.sent.slice(before);
      expect(cursors.isIsolated('host')).toBe(false);
      expect(kinds(recovered)).toContain('ReplayStart');
      expect(kinds(recovered)).not.toContain('Error');
      expect(f.host.socketCount()).toBe(1);
      expect(f.socket.readyState).toBe(1);
    } finally {
      await f.host.closeMatch();
    }
  });

  it.each([undefined, 1])(
    'keeps refused reader %s out of the registry while its refusal awaits',
    async (maximum) => {
      const f = await fixture(2);
      try {
        const original = f.store.getMatchMeta.bind(f.store);
        const attachedDuringRead: number[] = [];
        jest.spyOn(f.store, 'getMatchMeta').mockImplementation(async (id) => {
          attachedDuringRead.push(f.host.socketCount());
          return original(id);
        });
        await join(f, maximum);
        expect(attachedDuringRead.length).toBeGreaterThan(0);
        expect(attachedDuringRead.every((count) => count === 0)).toBe(true);
        expect(kinds(f.socket.sent)).toEqual([
          'LobbyUpdated',
          'Error',
          'Close',
        ]);
      } finally {
        await f.host.closeMatch();
      }
    },
  );

  it('tears down a socket whose rewind re-replay is refused, as a refused join does', async () => {
    const f = await fixture(2);
    try {
      await join(f, 2);
      // The rebuilt stream's seed is newer than this socket's reader.
      f.reseed(3);
      const before = f.socket.sent.length;
      await rewindFanOut(f.host);
      await settle();
      expect(kinds(f.socket.sent.slice(before))).toEqual([
        'LobbyUpdated',
        'Error',
        'Close',
      ]);
      expect(f.host.socketCount()).toBe(0);
      expect(f.socket.readyState).toBe(3);
      expect(f.socket.trace.at(-1)).toBe('detach');
    } finally {
      await f.host.closeMatch();
    }
  });
});
