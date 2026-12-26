/**
 * Multiplayer client wrapper tests.
 *
 * Verifies:
 *   - SessionJoin sent on open
 *   - Replay buffering (events between ReplayStart and ReplayEnd are
 *     drained as `event` callbacks AFTER `ready` fires)
 *   - Live events arriving during replay are queued, then flushed
 *   - Reconnect schedules with exponential backoff
 */

import type { IPlayerToken } from '@/types/multiplayer/Player';

import {
  RECORDED_BATTLE_RELEASE,
  REPLAY_FIDELITY_READER_MAX_VERSION,
} from '@/types/gameplay/ReplayFidelityVersion';
import {
  decodeTokenFromWire,
  encodeTokenForWire,
} from '@/types/multiplayer/Player';
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  MATCH_LOAD_FAILED,
  MATCH_RECORD_UNREADABLE,
  RECONNECT_INITIAL_MS,
  RECONNECT_MAX_MS,
  REPLAY_CHUNK_SIZE,
  SOCKET_OPEN_TIMEOUT_MS,
} from '@/types/multiplayer/Protocol';

import {
  connect,
  SIGN_IN_EXPIRED,
  SIGN_IN_REFUSED,
  type IClientWebSocket,
} from '../client';
import { WS_SIGN_IN_REFUSED } from '../socketCredentialProtocol';
import {
  credentialProtocols,
  fromBase64Url,
  WS_CREDENTIAL_PREFIX,
} from '../socketCredentialProtocol';

// Stand-in for `setTimeout` we can drive deterministically.
jest.useFakeTimers();

interface IMockSocket extends IClientWebSocket {
  inject(message: unknown): void;
  fireOpen(): void;
  fireClose(code?: number): void;
  sentRaw: string[];
}

interface IReplayReceiptCase {
  readonly name: string;
  readonly end: number;
  readonly overlap: boolean;
  readonly ordered: boolean;
  readonly duplicate: boolean;
  readonly failed: boolean;
  readonly missing: boolean;
  readonly live: number | null;
  readonly ack: number;
  readonly recovering: boolean;
  readonly collision?: boolean;
}

function makeMockSocketFactory(): {
  factory: (url: string, protocols?: string[]) => IClientWebSocket;
  lastSocket: () => IMockSocket;
  socketsCreated: number;
  readonly urls: string[];
  readonly offered: (string[] | undefined)[];
} {
  const sockets: IMockSocket[] = [];
  const urls: string[] = [];
  const offered: (string[] | undefined)[] = [];

  const factory = (_url: string, protocols?: string[]): IClientWebSocket => {
    urls.push(_url);
    offered.push(protocols);
    const sentRaw: string[] = [];
    const socket: IMockSocket = {
      readyState: 1,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      sentRaw,
      send(data: string) {
        sentRaw.push(data);
      },
      close() {
        socket.readyState = 3;
        socket.onclose?.({});
      },
      inject(message: unknown) {
        socket.onmessage?.({ data: JSON.stringify(message) });
      },
      fireOpen() {
        socket.onopen?.({});
      },
      fireClose(code) {
        socket.onclose?.({ code });
      },
    };
    sockets.push(socket);
    return socket;
  };

  return {
    factory,
    urls,
    offered,
    lastSocket: () => sockets[sockets.length - 1],
    get socketsCreated() {
      return sockets.length;
    },
  };
}

function liveEvent(
  f: { lastSocket: () => { inject: (m: unknown) => void } },
  sequence: number,
  id = `evt-${sequence}`,
): void {
  f.lastSocket().inject({
    kind: 'Event',
    matchId: 'm1',
    ts: new Date().toISOString(),
    event: { sequence, type: 'phase_changed', id },
  });
}

function liveDeliveredEvent(
  f: { lastSocket: () => { inject: (m: unknown) => void } },
  deliverySequence: number,
  sequence: number,
  id: string,
): void {
  f.lastSocket().inject({
    kind: 'Event',
    matchId: 'm1',
    ts: new Date().toISOString(),
    deliverySequence,
    event: { sequence, type: 'phase_changed', id },
  });
}

/** Every `intentId` this socket has been asked to send, in order. */
function intentIdsOn(socket: { sentRaw: string[] }): (string | undefined)[] {
  return socket.sentRaw
    .map((raw) => JSON.parse(raw) as { kind: string; intentId?: string })
    .filter((frame) => frame.kind === 'Intent')
    .map((frame) => frame.intentId);
}

/** Delivery receipts emitted after the client's event projection succeeds. */
function deliveryAcksOn(socket: { sentRaw: string[] }): number[] {
  return socket.sentRaw
    .map(
      (raw) => JSON.parse(raw) as { kind: string; deliverySequence?: number },
    )
    .filter((frame) => frame.kind === 'DeliveryAck')
    .map((frame) => frame.deliverySequence)
    .filter((sequence): sequence is number => typeof sequence === 'number');
}

function nowIsoForTest(): string {
  return new Date().toISOString();
}

/** Opens and closes an empty replay window so live traffic applies. */
function finishReplay(f: {
  lastSocket: () => { inject: (m: unknown) => void };
}): void {
  f.lastSocket().inject({
    kind: 'ReplayStart',
    matchId: 'm1',
    ts: new Date().toISOString(),
    fromSeq: 0,
    totalEvents: 0,
  });
  f.lastSocket().inject({
    kind: 'ReplayEnd',
    matchId: 'm1',
    ts: new Date().toISOString(),
    toSeq: 0,
  });
}

/**
 * Serves one player-projected replay on the open socket: ReplayStart
 * (carrying `marker` when given), one chunk numbering `ids` 0..n-1 in
 * delivery space, then ReplayEnd.
 */
function injectReplay(
  f: { lastSocket: () => { inject: (m: unknown) => void } },
  ids: readonly string[],
  marker: {
    readonly replacesStream?: true;
    readonly streamGeneration?: string;
    readonly [field: string]: unknown;
  } = {},
): void {
  const ts = new Date().toISOString();
  f.lastSocket().inject({
    kind: 'ReplayStart',
    matchId: 'm1',
    ts,
    fromDeliverySequence: 0,
    totalEvents: ids.length,
    ...marker,
  });
  f.lastSocket().inject({
    kind: 'ReplayChunk',
    matchId: 'm1',
    ts,
    deliverySequences: ids.map((_id, index) => index),
    events: ids.map((id) => ({ id, type: 'phase_changed' })),
  });
  f.lastSocket().inject({
    kind: 'ReplayEnd',
    matchId: 'm1',
    ts,
    toDeliverySequence: ids.length - 1,
  });
}

function seqOf(events: readonly unknown[]): number[] {
  return events.map((e) => (e as { sequence: number }).sequence);
}

describe('multiplayer client', () => {
  // Malformed openings at the old (3) and live (reader max) producers stay
  // INVALID_HISTORY; only a producer above the reader max asks for a reload.
  const FUTURE_REPLAY_FIDELITY_VERSION = REPLAY_FIDELITY_READER_MAX_VERSION + 1;
  it.each(
    (['replay', 'live', 'queued-live'] as const).flatMap((path) =>
      [
        RECORDED_BATTLE_RELEASE.writer,
        REPLAY_FIDELITY_READER_MAX_VERSION,
        FUTURE_REPLAY_FIDELITY_VERSION,
      ].map((version) => [path, version] as const),
    ),
  )(
    'refuses an incomplete or unsupported %s producer %i before delivery, receipts or readiness',
    (path, version) => {
      const future = version > REPLAY_FIDELITY_READER_MAX_VERSION;
      const f = makeMockSocketFactory();
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      const delivered = jest.fn();
      const ready = jest.fn();
      const errors = jest.fn();
      client.on('event', delivered);
      client.on('ready', ready);
      client.on('error', errors);
      f.lastSocket().fireOpen();
      if (path === 'live') finishReplay(f);
      ready.mockClear();
      const ts = nowIsoForTest();
      const event = {
        id: 'created',
        sequence: 0,
        type: 'game_created',
        payload: { replayFidelityVersion: version },
      };
      if (path === 'replay') {
        f.lastSocket().inject({
          kind: 'ReplayStart',
          matchId: 'm1',
          ts,
          fromSeq: 0,
          totalEvents: 1,
        });
        f.lastSocket().inject({
          kind: 'ReplayChunk',
          matchId: 'm1',
          ts,
          events: [event],
          deliverySequences: [0],
        });
      } else {
        f.lastSocket().inject({
          kind: 'Event',
          matchId: 'm1',
          ts,
          event,
          deliverySequence: 0,
        });
      }
      f.lastSocket().inject({
        kind: 'ReplayEnd',
        matchId: 'm1',
        ts,
        toSeq: 0,
        toDeliverySequence: 0,
      });
      expect(delivered).not.toHaveBeenCalled();
      expect(ready).not.toHaveBeenCalled();
      expect(errors).toHaveBeenCalledWith(
        expect.objectContaining({
          code: future ? 'PROTOCOL_VIOLATION' : 'INVALID_HISTORY',
          reason: expect.stringContaining(
            future ? 'reload-required:' : 'battle opening',
          ),
        }),
      );
      expect(deliveryAcksOn(f.lastSocket())).toEqual([]);
      expect(client.lastSeq()).toBe(-1);
      expect(client.lifecycle()).toMatchObject({
        ready: false,
        reconnectScheduled: false,
      });
      jest.advanceTimersByTime(60_000);
      expect(f.socketsCreated).toBe(1);
      expect(f.lastSocket().readyState).toBe(3);
      client.close();
    },
  );

  it('keeps a server reload refusal terminal even if Close and ReplayEnd are already queued', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const errors = jest.fn();
    const closed = jest.fn();
    const ready = jest.fn();
    client.on('error', errors);
    client.on('close', closed);
    client.on('ready', ready);
    f.lastSocket().fireOpen();
    const refusal = {
      matchId: 'm1',
      ts: nowIsoForTest(),
      code: 'PROTOCOL_VIOLATION',
      reason: 'reload-required: Reload this tab to open this match.',
    };
    f.lastSocket().inject({ ...refusal, kind: 'Error' });
    f.lastSocket().inject({ ...refusal, kind: 'Close' });
    finishReplay(f);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(closed).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(client.lifecycle()).toMatchObject({
      ready: false,
      reconnectScheduled: false,
    });
    client.close();
  });

  it('keeps a legacy client ready without opponent refusals and settles only its own reply', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    const socket = f.lastSocket();
    socket.fireOpen();
    socket.inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: nowIsoForTest(),
      fromSeq: 0,
      toSeq: -1,
      totalEvents: 0,
    });
    socket.inject({ kind: 'ReplayEnd', matchId: 'm1', ts: nowIsoForTest() });
    client.send({ kind: 'AdvancePhase' });
    const [intentId] = intentIdsOn(socket);
    const errors: unknown[] = [];
    client.on('error', (error) => {
      errors.push(error);
    });
    const before = client.lifecycle();
    // The opponent's refused intent produces no traffic here. Ordinary heartbeat continues.
    socket.inject({ kind: 'Heartbeat', matchId: 'm1', ts: nowIsoForTest() });
    expect(client.lifecycle()).toEqual(before);
    expect(client.isReady()).toBe(true);
    expect(errors).toEqual([]);
    socket.inject({
      kind: 'Error',
      matchId: 'm1',
      ts: nowIsoForTest(),
      code: 'INVALID_INTENT',
      reason: 'That order is not possible now.',
      intentId,
    });
    expect(client.lifecycle().pendingIntentCount).toBe(0);
    expect(client.isReady()).toBe(true);
    expect(errors).toEqual([
      expect.objectContaining({
        code: 'INVALID_INTENT',
        reason: 'That order is not possible now.',
      }),
    ]);
    client.close();
  });

  it('U4 settles only the answered lobby intent before notifying listeners', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    client.send({ kind: 'SetReady', slotId: 'alpha-1', ready: true });
    const [intentId] = intentIdsOn(f.lastSocket());
    expect(intentId).toEqual(expect.any(String));
    expect(client.lifecycle().pendingIntentCount).toBe(1);
    const update = {
      kind: 'LobbyUpdated',
      matchId: 'm1',
      ts: nowIsoForTest(),
      seats: [],
      status: 'lobby',
      hostPlayerId: 'p1',
    };
    f.lastSocket().inject(update);
    f.lastSocket().inject({ ...update, intentId: 'another-player-intent' });
    expect(client.lifecycle().pendingIntentCount).toBe(1);
    const pendingAtNotification: number[] = [];
    const delivered: unknown[] = [];
    client.on('event', (message) => {
      delivered.push(message);
      pendingAtNotification.push(client.lifecycle().pendingIntentCount);
    });
    f.lastSocket().inject({ ...update, intentId });
    expect(client.lifecycle().pendingIntentCount).toBe(0);
    expect(pendingAtNotification).toEqual([0]);
    expect(delivered).toEqual([{ ...update, intentId }]);
    client.send({ kind: 'SetReady', slotId: 'alpha-1', ready: false });
    f.lastSocket().inject({ ...update, intentId });
    expect(client.lifecycle().pendingIntentCount).toBe(1);
    const [, secondId] = intentIdsOn(f.lastSocket());
    f.lastSocket().inject({
      kind: 'Error',
      matchId: 'm1',
      ts: nowIsoForTest(),
      code: 'INVALID_INTENT',
      intentId: secondId,
    });
    expect(client.lifecycle().pendingIntentCount).toBe(0);
    client.close();
  });

  it('keeps the credential out of the socket URL', () => {
    // A query string is the worst place for a bearer token: it lands in
    // access logs, proxy logs, and crash reports, none of which expect
    // to hold secrets. The subprotocol header is a real header.
    const f = makeMockSocketFactory();
    connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );

    expect(f.urls[0]).toContain('matchId=m1');
    expect(f.urls[0]).not.toContain('token=');
    expect(f.urls[0]).not.toContain('tok');
    expect(f.offered[0]).toEqual(credentialProtocols('tok'));
  });

  it('puts a match-scoped structured token on the credential subprotocol', () => {
    const token: IPlayerToken = {
      playerId: 'pid_scoped',
      issuedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-01T01:00:00.000Z',
      publicKey: 'public-key',
      signature: 'signature',
      scope: { kind: 'match', id: 'm1' },
    };
    const f = makeMockSocketFactory();
    connect(
      'ws://localhost/x',
      'm1',
      { playerId: token.playerId, token },
      { socketFactory: f.factory, reconnect: false },
    );

    const offered = f.offered[0] ?? [];
    const credential = offered.find((entry) =>
      entry.startsWith(WS_CREDENTIAL_PREFIX),
    );
    expect(credential).toBeDefined();
    const wire = fromBase64Url(
      (credential ?? '').slice(WS_CREDENTIAL_PREFIX.length),
    );
    expect(decodeTokenFromWire(wire)?.scope).toEqual({
      kind: 'match',
      id: 'm1',
    });
    expect(credentialProtocols(wire)).toEqual(offered);
  });

  it('keeps a quiet session alive by sending heartbeats', () => {
    // The server reaps a socket after HEARTBEAT_TIMEOUT_MS of silence,
    // and `lastInboundAt` only moves on INBOUND traffic. A player who
    // is watching rather than acting - a spectator, or anyone waiting
    // out an opponent's turn - sends nothing, so a healthy connection
    // was being closed for being quiet.
    const f = makeMockSocketFactory();
    connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    f.lastSocket().sentRaw.length = 0;

    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);

    const kinds = f
      .lastSocket()
      .sentRaw.map((raw) => (JSON.parse(raw) as { kind: string }).kind);
    expect(kinds).toContain('Heartbeat');
    // At the server's own interval, comfortably inside its timeout.
    expect(kinds.filter((kind) => kind === 'Heartbeat').length).toBeGreaterThan(
      1,
    );
  });

  it('retries an unanswered intent with the same identity after a reconnect', () => {
    // The scenario the identity exists for: the connection drops after
    // submission and before any receipt. The player's command must not
    // be silently lost, and the retry must carry the ORIGINAL id - a
    // fresh one would let the server apply the same command twice if
    // the first attempt did land before the socket died.
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    f.lastSocket().fireOpen();
    f.lastSocket().sentRaw.length = 0;
    client.send({ kind: 'AdvancePhase' } as never);
    const sentId = intentIdsOn(f.lastSocket())[0];
    expect(typeof sentId).toBe('string');

    // The socket dies before any receipt, and the client reconnects.
    f.lastSocket().fireClose();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    expect(f.socketsCreated).toBe(2);
    f.lastSocket().fireOpen();
    f.lastSocket().sentRaw.length = 0;
    finishReplay(f);

    expect(intentIdsOn(f.lastSocket())).toEqual([sentId]);
  });

  it('does not retry an intent the server already answered', () => {
    // The control, and the reason clearing has to be keyed on the id:
    // re-sending a command that was already committed is exactly the
    // double-apply the identity is meant to prevent. A retry rule that
    // fired for everything would pass the row above and break this.
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    f.lastSocket().fireOpen();
    finishReplay(f);
    f.lastSocket().sentRaw.length = 0;
    client.send({ kind: 'AdvancePhase' } as never);
    const sentId = intentIdsOn(f.lastSocket())[0];

    // The server commits it, stamping the id onto the produced event -
    // which is how the client learns the attempt reached authority.
    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: nowIsoForTest(),
      event: {
        type: 'phase_changed',
        sequence: 1,
        payload: { intentId: sentId },
      },
    });

    f.lastSocket().fireClose();
    jest.advanceTimersByTime(60_000);
    f.lastSocket().fireOpen();
    f.lastSocket().sentRaw.length = 0;
    finishReplay(f);

    expect(intentIdsOn(f.lastSocket())).toEqual([]);
  });

  it('stamps every intent with an identity the server can dedupe on', () => {
    // The server's replay-attack protection is `intentId`-shaped: it
    // keeps a bounded set of accepted ids and refuses a repeat with
    // DUPLICATE_INTENT. The field is optional on the schema for pre-M2
    // clients, and the server SKIPS the duplicate check entirely when it
    // is absent — so an unstamped intent is not merely unlabelled, it is
    // exempt from replay protection. Protocol.ts asserts "the M2 client
    // always stamps one", and that is the claim under test.
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    f.lastSocket().sentRaw.length = 0;

    client.send({ kind: 'AdvancePhase' } as never);

    const intents = f
      .lastSocket()
      .sentRaw.map(
        (raw) => JSON.parse(raw) as { kind: string; intentId?: string },
      )
      .filter((frame) => frame.kind === 'Intent');
    expect(intents).toHaveLength(1);
    expect(typeof intents[0]?.intentId).toBe('string');
    expect(intents[0]?.intentId ?? '').not.toHaveLength(0);
  });

  it('gives a different identity to each distinct intent', () => {
    // The control. A constant id would satisfy the row above and be
    // worse than none: the server would refuse the player's SECOND
    // command of the match as a replay.
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    f.lastSocket().sentRaw.length = 0;

    client.send({ kind: 'AdvancePhase' } as never);
    client.send({ kind: 'AdvancePhase' } as never);

    const ids = f
      .lastSocket()
      .sentRaw.map(
        (raw) => JSON.parse(raw) as { kind: string; intentId?: string },
      )
      .filter((frame) => frame.kind === 'Intent')
      .map((frame) => frame.intentId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('gives up on a server that has gone silent', () => {
    // The other half of the bidirectional heartbeat. The client sends
    // its own keepalives, but nothing was watching for the SERVER going
    // quiet — the inbound Heartbeat handler said in as many words that
    // clients do not need to echo, and then did nothing with it. A
    // half-open socket looks exactly like a healthy idle one from here,
    // so the client sat in a dead connection indefinitely instead of
    // reconnecting into a live one.
    const f = makeMockSocketFactory();
    connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();

    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS + 1);

    expect(f.lastSocket().readyState).toBe(3);
  });

  it.each([
    ['stopped answering', true, HEARTBEAT_TIMEOUT_MS],
    ['never opened', false, SOCKET_OPEN_TIMEOUT_MS],
  ])(
    'reconnects past a socket that %s and never reports its close',
    (_name, opened, limit) => {
      const f = makeMockSocketFactory();
      const closes: unknown[] = [];
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      client.on('close', (reason) => closes.push(reason));
      const dead = f.lastSocket();
      // A peer that is gone answers no close handshake either.
      dead.close = () => undefined;
      if (opened) dead.fireOpen();

      jest.advanceTimersByTime(limit - 1);
      expect(closes).toHaveLength(0);
      jest.advanceTimersByTime(1);
      expect(closes).toHaveLength(1);
      jest.advanceTimersByTime(5_000);
      const next = f.lastSocket();
      expect(next).not.toBe(dead);
      next.fireOpen();

      // Whatever the dead socket still reports changes nothing.
      dead.onopen?.({});
      dead.onclose?.({});
      expect(closes).toHaveLength(1);
      expect(f.lastSocket()).toBe(next);
      expect(next.sentRaw.map((raw) => JSON.parse(raw).kind)).toEqual([
        'SessionJoin',
      ]);
      client.close();
    },
  );

  it('stays connected while the server is still talking', () => {
    // The control. A liveness deadline that fires regardless of traffic
    // would pass the row above by closing every connection on a timer.
    const f = makeMockSocketFactory();
    connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();

    // Valid inbound traffic, spaced inside the deadline, well past the
    // point where silence alone would have closed the socket.
    for (let tick = 0; tick < 4; tick += 1) {
      jest.advanceTimersByTime(Math.floor(HEARTBEAT_TIMEOUT_MS / 2));
      f.lastSocket().inject({
        kind: 'Heartbeat',
        matchId: 'm1',
        ts: new Date().toISOString(),
      });
    }

    expect(f.lastSocket().readyState).toBe(1);
  });

  it('stops heartbeating once the caller closes the client', () => {
    // A timer that outlives the socket keeps the process alive and
    // writes to a closed socket forever.
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    client.close();
    f.lastSocket().sentRaw.length = 0;

    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);

    expect(f.lastSocket().sentRaw).toHaveLength(0);
  });

  it('applies an event that skips a sequence, because sparse is normal', () => {
    // A fog-of-war viewer's stream is LEGITIMATELY sparse - the server
    // filters each event per recipient and skips the send entirely when
    // it is not visible to them, keeping the authority sequence on
    // everything else. Treating the next arrival as a "gap" and holding
    // it would stall such a client permanently, because the sequence it
    // is waiting for is one it is never allowed to see.
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => applied.push(e));
    f.lastSocket().fireOpen();
    finishReplay(f);
    applied.length = 0;

    liveEvent(f, 0);
    liveEvent(f, 1);
    // 2 is filtered out for this viewer and never sent.
    liveEvent(f, 3);

    expect(seqOf(applied)).toEqual([0, 1, 3]);
    expect(client.lastSeq()).toBe(3);
  });

  it('does not re-apply a delivery that arrives after a later one', () => {
    // Delivery ordering, not authority ordering, governs replay. A
    // repeated old slot after a gap is normal at-least-once traffic.
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => applied.push(e));
    f.lastSocket().fireOpen();
    finishReplay(f);
    applied.length = 0;

    liveDeliveredEvent(f, 0, 0, 'evt-0');
    liveDeliveredEvent(f, 2, 2, 'evt-2');
    liveDeliveredEvent(f, 0, 0, 'evt-0');

    expect(seqOf(applied)).toEqual([0, 2]);
    expect(client.lastSeq()).toBe(2);
  });

  it('blocks the stream when two different events claim one sequence', () => {
    // A repeat of a sequence is ordinary at-least-once traffic. A
    // DIFFERENT event under the same sequence is not - it means the
    // stream forked, and quietly ignoring the second would hide the
    // fork rather than report it.
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const errors: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => applied.push(e));
    client.on('error', (e) => errors.push(e));
    f.lastSocket().fireOpen();
    finishReplay(f);
    applied.length = 0;

    liveDeliveredEvent(f, 0, 0, 'evt-0');
    liveDeliveredEvent(f, 0, 0, 'evt-0-forked');
    liveDeliveredEvent(f, 1, 1, 'evt-1');

    expect(errors).toContainEqual(
      expect.objectContaining({ reason: 'sequence-collision' }),
    );
    // Nothing after the collision is applied: the fork means the rest
    // of the stream cannot be trusted.
    expect(seqOf(applied)).toEqual([0]);
  });

  it('admits a delivery frame even when its authority sequence lies', () => {
    // Slice B deliberately retires authority-sequence admission. A
    // player projection cannot depend on an authority sequence the
    // projector strips in production, so a new delivery slot remains
    // valid even when a legacy/test frame carries a conflicting one.
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const errors: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => applied.push(e));
    client.on('error', (e) => errors.push(e));
    f.lastSocket().fireOpen();
    finishReplay(f);
    applied.length = 0;

    liveDeliveredEvent(f, 0, 10, 'evt-a');
    liveDeliveredEvent(f, 1, 10, 'evt-a-with-lying-sequence');

    expect(errors).toHaveLength(0);
    expect(seqOf(applied)).toEqual([10, 10]);
  });

  it('acknowledges only the highest contiguous delivery after projection', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', () => undefined);
    f.lastSocket().fireOpen();
    finishReplay(f);
    f.lastSocket().sentRaw.length = 0;

    liveDeliveredEvent(f, 0, 10, 'evt-0');
    liveDeliveredEvent(f, 1, 11, 'evt-1');
    liveDeliveredEvent(f, 3, 13, 'evt-3');

    // Mutant: acknowledging every applied frame would include 3.
    expect(deliveryAcksOn(f.lastSocket())).toEqual([0, 1]);
  });

  it('sends the heartbeat of the server back after the receipts for what came before it', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    finishReplay(f);
    f.lastSocket().sentRaw.length = 0;

    liveDeliveredEvent(f, 0, 10, 'evt-0');
    const ts = '3025-01-01T00:00:00.000Z';
    f.lastSocket().inject({ kind: 'Heartbeat', matchId: 'm1', ts });

    const sent = f.lastSocket().sentRaw.map((raw) => JSON.parse(raw));
    expect(sent.map(({ kind }) => kind)).toEqual(['DeliveryAck', 'Heartbeat']);
    expect(sent[1].ts).toBe(ts);
    client.close();
  });

  it('does not acknowledge a delivery whose projected reducer fails', () => {
    const f = makeMockSocketFactory();
    const errors: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', () => {
      throw new Error('projected reducer failed');
    });
    client.on('error', (error) => errors.push(error));
    f.lastSocket().fireOpen();
    finishReplay(f);
    f.lastSocket().sentRaw.length = 0;

    liveDeliveredEvent(f, 0, 10, 'evt-0');

    expect(deliveryAcksOn(f.lastSocket())).toEqual([]);
    expect(errors).toContainEqual(
      expect.objectContaining({ reason: 'delivery-apply-failed' }),
    );
    // Controlled recovery is the existing SessionJoin tail request.
    expect(
      f
        .lastSocket()
        .sentRaw.map((raw) => JSON.parse(raw) as { kind: string })
        .some((frame) => frame.kind === 'SessionJoin'),
    ).toBe(true);
  });

  it('treats an identical repeat as a duplicate, not a collision', () => {
    // The control. Without it, "blocks on collision" would pass equally
    // against a client that blocked on every duplicate - which would
    // take down a healthy session on ordinary redelivery.
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const errors: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => applied.push(e));
    client.on('error', (e) => errors.push(e));
    f.lastSocket().fireOpen();
    finishReplay(f);
    applied.length = 0;

    liveEvent(f, 0, 'evt-0');
    liveEvent(f, 0, 'evt-0');
    liveEvent(f, 1, 'evt-1');

    expect(errors).toHaveLength(0);
    expect(seqOf(applied)).toEqual([0, 1]);
  });

  it('advances through a replay chunk that skips a sequence', () => {
    // Replay is fog-filtered per viewer for the same reason live
    // traffic is, so it is sparse for the same reason and no
    // contiguity can be asserted on it either.
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    f.lastSocket().inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: new Date().toISOString(),
      fromSeq: 0,
      totalEvents: 2,
    });
    f.lastSocket().inject({
      kind: 'ReplayChunk',
      matchId: 'm1',
      ts: new Date().toISOString(),
      events: [
        { sequence: 0, type: 'phase_changed', id: 'r0' },
        { sequence: 2, type: 'phase_changed', id: 'r2' },
      ],
    });
    f.lastSocket().inject({
      kind: 'ReplayEnd',
      matchId: 'm1',
      ts: new Date().toISOString(),
      toSeq: 2,
    });

    expect(client.lastSeq()).toBe(2);
  });

  it.each<IReplayReceiptCase>([
    {
      name: 'captured authority order',
      end: 76,
      overlap: false,
      ordered: false,
      duplicate: false,
      failed: false,
      missing: false,
      live: null,
      ack: 76,
      recovering: false,
    },
    {
      name: 'ordered replay',
      end: 76,
      overlap: false,
      ordered: true,
      duplicate: false,
      failed: false,
      missing: false,
      live: null,
      ack: 76,
      recovering: false,
    },
    {
      name: 'duplicate replay',
      end: 76,
      overlap: false,
      ordered: false,
      duplicate: true,
      failed: false,
      missing: false,
      live: null,
      ack: 76,
      recovering: false,
    },
    {
      name: 'failed reducer',
      end: 76,
      overlap: false,
      ordered: false,
      duplicate: false,
      failed: true,
      missing: false,
      live: null,
      ack: 4,
      recovering: true,
    },
    {
      name: 'missing backfill across repeated replay',
      end: 76,
      overlap: false,
      ordered: false,
      duplicate: true,
      failed: false,
      missing: true,
      live: null,
      ack: 5,
      recovering: true,
    },
    {
      name: 'concurrent live delivery',
      end: 76,
      overlap: false,
      ordered: false,
      duplicate: false,
      failed: false,
      missing: false,
      live: 77,
      ack: 77,
      recovering: false,
    },
    {
      name: 'concurrent live delivery with a real gap',
      end: 76,
      overlap: false,
      ordered: false,
      duplicate: false,
      failed: false,
      missing: false,
      live: 78,
      ack: 76,
      recovering: true,
    },
    ...[false, true].map((overlap) => ({
      name: `large replay beyond the identity window (overlap=${overlap})`,
      end: 1000,
      overlap,
      ordered: false,
      duplicate: true,
      failed: false,
      missing: false,
      live: null,
      ack: 1000,
      recovering: false,
    })),
    {
      name: 'large replay refuses a late collision beyond the identity window',
      end: 1000,
      overlap: false,
      ordered: false,
      duplicate: false,
      failed: false,
      missing: false,
      live: null,
      ack: 7,
      recovering: true,
      collision: true,
    },
  ])(
    'reconciles applied replay receipts: $name',
    ({
      end,
      overlap,
      ordered,
      duplicate,
      failed,
      missing,
      live,
      ack,
      recovering,
      collision = false,
    }) => {
      const f = makeMockSocketFactory();
      const applied: number[] = [];
      const errors: unknown[] = [];
      let rejectBackfill = failed;
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory, reconnect: false },
      );
      client.on('event', (event) => {
        const delivery = Number((event as { id: string }).id.slice(2));
        if (rejectBackfill && delivery === 5)
          throw new Error('projection failed');
        applied.push(delivery);
      });
      client.on('error', (error) => errors.push(error));
      f.lastSocket().fireOpen();
      if (overlap) {
        finishReplay(f);
        for (const delivery of [0, 1, 2, 3, 4, 8]) {
          f.lastSocket().inject({
            kind: 'Event',
            matchId: 'm1',
            ts: nowIsoForTest(),
            deliverySequence: delivery,
            event: { id: `r-${delivery}`, type: 'phase_changed' },
          });
        }
      }
      const deliveries = ordered
        ? Array.from({ length: end + 1 }, (_, index) => index)
        : [
            0,
            1,
            2,
            3,
            4,
            8,
            5,
            6,
            7,
            ...Array.from({ length: end - 8 }, (_, index) => index + 9),
          ];
      const replayed = deliveries.filter(
        (delivery) => !missing || delivery !== 6,
      );
      const ts = nowIsoForTest();
      const replay = () => {
        f.lastSocket().inject({
          kind: 'ReplayStart',
          matchId: 'm1',
          ts,
          fromDeliverySequence: 0,
          totalEvents: replayed.length,
        });
        const receiveChunk = (chunk: readonly number[]) => {
          f.lastSocket().inject({
            kind: 'ReplayChunk',
            matchId: 'm1',
            ts,
            deliverySequences: chunk,
            // Player projections carry no authority sequence. Array order is authoritative.
            events: chunk.map((delivery) => ({
              id: `r-${delivery}`,
              type: 'phase_changed',
            })),
          });
        };
        for (
          let offset = 0;
          offset < replayed.length;
          offset += REPLAY_CHUNK_SIZE
        ) {
          receiveChunk(replayed.slice(offset, offset + REPLAY_CHUNK_SIZE));
        }
        if (duplicate) receiveChunk(replayed.slice(0, 1));
        if (collision) {
          f.lastSocket().inject({
            kind: 'ReplayChunk',
            matchId: 'm1',
            ts,
            deliverySequences: [0, end + 1],
            events: [
              { id: 'fork', type: 'phase_changed' },
              { id: `r-${end + 1}`, type: 'phase_changed' },
            ],
          });
        }
        if (live !== null) {
          f.lastSocket().inject({
            kind: 'Event',
            matchId: 'm1',
            ts,
            deliverySequence: live,
            event: { id: `r-${live}`, type: 'phase_changed' },
          });
        }
        f.lastSocket().inject({
          kind: 'ReplayEnd',
          matchId: 'm1',
          ts,
          toDeliverySequence: collision ? end + 1 : end,
        });
      };
      replay();
      if (duplicate) replay();
      expect(applied).toEqual(
        failed
          ? [0, 1, 2, 3, 4, 8]
          : [...replayed, ...(live !== null ? [live] : [])],
      );
      expect(deliveryAcksOn(f.lastSocket()).slice(-1)).toEqual([ack]);
      expect(
        deliveryAcksOn(f.lastSocket()).every((receipt) => receipt <= ack),
      ).toBe(true);
      expect(client.lifecycle().recoveringFromGap).toBe(recovering);
      expect(client.lifecycle().blockedBySequenceCollision).toBe(collision);
      if (collision) {
        expect(errors).toContainEqual({
          code: 'PROTOCOL_VIOLATION',
          reason: 'sequence-collision',
        });
      }
      if (failed || collision) expect(client.isReady()).toBe(false);
      if (failed) {
        rejectBackfill = false;
        replay();
        expect(applied).toEqual(replayed);
        expect(deliveryAcksOn(f.lastSocket()).slice(-1)).toEqual([end]);
        expect(client.lifecycle().recoveringFromGap).toBe(false);
        expect(client.isReady()).toBe(true);
      }
      client.close();
    },
  );

  it.each([77, 78])(
    'resumes live delivery %i after reconnect backfills join already applied deliveries',
    (nextDelivery) => {
      const f = makeMockSocketFactory();
      const applied: number[] = [];
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      client.on('event', (event) =>
        applied.push((event as { sequence: number }).sequence),
      );
      f.lastSocket().fireOpen();
      finishReplay(f);
      const later = [8, ...Array.from({ length: 68 }, (_, index) => index + 9)];
      const beforeReconnect = [0, 1, 2, 3, 4, ...later];
      for (const delivery of beforeReconnect) {
        liveDeliveredEvent(f, delivery, delivery, `r-${delivery}`);
      }
      expect(deliveryAcksOn(f.lastSocket()).slice(-1)).toEqual([4]);
      f.lastSocket().fireClose();
      jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
      f.lastSocket().fireOpen();
      const ts = nowIsoForTest();
      const replayed = [8, 5, 6, 7, ...later.slice(1)];
      f.lastSocket().inject({
        kind: 'ReplayStart',
        matchId: 'm1',
        ts,
        fromDeliverySequence: 5,
        totalEvents: replayed.length,
      });
      f.lastSocket().inject({
        kind: 'ReplayChunk',
        matchId: 'm1',
        ts,
        deliverySequences: replayed,
        events: replayed.map((delivery) => ({
          id: `r-${delivery}`,
          sequence: delivery,
          type: 'phase_changed',
        })),
      });
      f.lastSocket().inject({
        kind: 'ReplayEnd',
        matchId: 'm1',
        ts,
        toDeliverySequence: 76,
      });
      expect(applied).toEqual([...beforeReconnect, 5, 6, 7]);
      expect(deliveryAcksOn(f.lastSocket()).slice(-1)).toEqual([76]);
      expect(client.lifecycle().recoveringFromGap).toBe(false);

      liveDeliveredEvent(f, nextDelivery, nextDelivery, `r-${nextDelivery}`);
      expect(applied).toEqual([...beforeReconnect, 5, 6, 7, nextDelivery]);
      expect(deliveryAcksOn(f.lastSocket()).slice(-1)).toEqual([
        nextDelivery === 77 ? 77 : 76,
      ]);
      expect(client.lifecycle().recoveringFromGap).toBe(nextDelivery === 78);
      client.close();
    },
  );

  it('sends SessionJoin on open', () => {
    const f = makeMockSocketFactory();
    connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      {
        socketFactory: f.factory,
        reconnect: false,
      },
    );
    f.lastSocket().fireOpen();
    expect(f.lastSocket().sentRaw.length).toBe(1);
    const sent = JSON.parse(f.lastSocket().sentRaw[0]) as {
      kind: string;
      matchId: string;
      playerId: string;
      token: string;
    };
    expect(sent.kind).toBe('SessionJoin');
    expect(sent.matchId).toBe('m1');
    expect(sent.playerId).toBe('p1');
    expect(sent.token).toBe('tok');
  });

  it('buffers events during replay and fires ready then drains', () => {
    const f = makeMockSocketFactory();
    const events: unknown[] = [];
    let readyFired = false;

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => events.push(e));
    client.on('ready', () => {
      readyFired = true;
    });

    f.lastSocket().fireOpen();

    // Server sends a replay batch.
    f.lastSocket().inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: new Date().toISOString(),
      fromSeq: 0,
      totalEvents: 2,
    });
    f.lastSocket().inject({
      kind: 'ReplayChunk',
      matchId: 'm1',
      ts: new Date().toISOString(),
      events: [
        { id: 'a', sequence: 0 },
        { id: 'b', sequence: 1 },
      ],
    });
    // No events yet — they're buffered until ReplayEnd.
    expect(events.length).toBe(0);
    expect(readyFired).toBe(false);

    f.lastSocket().inject({
      kind: 'ReplayEnd',
      matchId: 'm1',
      ts: new Date().toISOString(),
      toSeq: 1,
    });
    expect(readyFired).toBe(true);
    expect(events.length).toBe(2);

    // A live event after ready fires immediately.
    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      event: { id: 'c', sequence: 2 },
    });
    expect(events.length).toBe(3);
    expect(client.lastSeq()).toBe(2);
    expect(client.isReady()).toBe(true);
  });

  it('queues live events that arrive during replay and flushes after ready', () => {
    const f = makeMockSocketFactory();
    const events: unknown[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => events.push(e));

    f.lastSocket().fireOpen();
    f.lastSocket().inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: new Date().toISOString(),
      fromSeq: 0,
      totalEvents: 0,
    });
    // A live event arrives BEFORE ReplayEnd.
    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      event: { id: 'live-1', sequence: 0 },
    });
    expect(events.length).toBe(0);
    f.lastSocket().inject({
      kind: 'ReplayEnd',
      matchId: 'm1',
      ts: new Date().toISOString(),
      toSeq: 0,
    });
    expect(events.length).toBe(1);
  });

  it('applies a live event that overlaps the replay window exactly once (M1)', () => {
    const f = makeMockSocketFactory();
    const events: { id?: string }[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => events.push(e as { id?: string }));

    f.lastSocket().fireOpen();
    f.lastSocket().inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: new Date().toISOString(),
      fromSeq: 0,
      totalEvents: 1,
    });
    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      deliverySequence: 0,
      event: { id: 'overlap', sequence: 0, type: 'phase_changed' },
    });
    f.lastSocket().inject({
      kind: 'ReplayChunk',
      matchId: 'm1',
      ts: new Date().toISOString(),
      deliverySequences: [0],
      events: [{ id: 'overlap', sequence: 0, type: 'phase_changed' }],
    });
    expect(events).toEqual([]);
    f.lastSocket().inject({
      kind: 'ReplayEnd',
      matchId: 'm1',
      ts: new Date().toISOString(),
      toSeq: 0,
    });
    expect(events.filter((event) => event.id === 'overlap')).toHaveLength(1);

    liveEvent(f, 1, 'post-recovery');
    expect(events.map((event) => event.id)).toEqual([
      'overlap',
      'post-recovery',
    ]);
  });

  it('applies a live Event then a from-zero ReplayChunk overlap once, and still admits the next delivery', () => {
    // Finding #90's measured reload order: live Event deliverySequence=5
    // (player wire: event.sequence is undefined), then ReplayStart,
    // ReplayChunk deliverySequences [0..5], ReplayEnd. The overlap must
    // not double-apply. A genuinely new delivery after the replay is
    // the control that admission did not wedge shut.
    const f = makeMockSocketFactory();
    const applied: { id?: string }[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => applied.push(e as { id?: string }));

    f.lastSocket().fireOpen();
    finishReplay(f);
    applied.length = 0;

    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      deliverySequence: 5,
      event: { id: 'missed', type: 'movement_locked' },
    });
    const afterLive = applied.map((event) => event.id);
    expect(afterLive).toEqual(['missed']);

    f.lastSocket().inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: new Date().toISOString(),
      fromSeq: 0,
      totalEvents: 6,
    });
    f.lastSocket().inject({
      kind: 'ReplayChunk',
      matchId: 'm1',
      ts: new Date().toISOString(),
      deliverySequences: [0, 1, 2, 3, 4, 5],
      events: [
        { id: 'r0', type: 'phase_changed' },
        { id: 'r1', type: 'phase_changed' },
        { id: 'r2', type: 'phase_changed' },
        { id: 'r3', type: 'phase_changed' },
        { id: 'r4', type: 'phase_changed' },
        { id: 'missed', type: 'movement_locked' },
      ],
    });
    f.lastSocket().inject({
      kind: 'ReplayEnd',
      matchId: 'm1',
      ts: new Date().toISOString(),
      toSeq: 5,
    });
    expect(applied.map((event) => event.id)).toEqual(afterLive);

    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      deliverySequence: 6,
      event: { id: 'after-replay', type: 'movement_locked' },
    });
    expect(applied.map((event) => event.id)).toEqual([
      'missed',
      'after-replay',
    ]);
  });

  it('a replace-stream ReplayStart drops the applied stream: the replayed prefix applies again and the next delivery is not a collision', () => {
    // U22a: after a committed GM rewind the server replays the rebuilt
    // stream to an open socket with numbering restarted at 0. Without
    // the marker every item is a duplicate of what this client holds
    // and the first new frame collides (the control row below).
    const f = makeMockSocketFactory();
    const order: string[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => order.push(`event:${(e as { id: string }).id}`));
    client.on('streamReplaced', () => order.push('streamReplaced'));
    f.lastSocket().fireOpen();
    injectReplay(f, ['a0', 'a1', 'a2', 'a3']);
    order.length = 0;

    injectReplay(f, ['a0', 'a1'], { replacesStream: true });
    expect(order).toEqual(['streamReplaced', 'event:a0', 'event:a1']);

    liveDeliveredEvent(f, 2, 2, 'b2');
    expect(order[order.length - 1]).toBe('event:b2');
    expect(client.lifecycle().blockedBySequenceCollision).toBe(false);
    expect(deliveryAcksOn(f.lastSocket()).slice(-1)).toEqual([2]);
  });

  it('a ReplayStart without the marker keeps the applied stream (control for the replace-stream row)', () => {
    const f = makeMockSocketFactory();
    const order: string[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => order.push(`event:${(e as { id: string }).id}`));
    client.on('streamReplaced', () => order.push('streamReplaced'));
    f.lastSocket().fireOpen();
    injectReplay(f, ['a0', 'a1', 'a2', 'a3']);
    order.length = 0;

    injectReplay(f, ['a0', 'a1']);
    expect(order).toEqual([]);

    liveDeliveredEvent(f, 2, 2, 'b2');
    expect(order).toEqual([]);
    expect(client.lifecycle().blockedBySequenceCollision).toBe(true);
  });

  it('a replace-stream replay drops an unanswered pre-rewind intent instead of resending it', () => {
    // A committed GM rewind voids the stream the command was issued
    // against; resending it after the replacement replay would submit a
    // pre-rewind order into the rebuilt timeline.
    const f = makeMockSocketFactory();
    const cleared: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('streamReplaced', (payload) => cleared.push(payload));
    f.lastSocket().fireOpen();
    injectReplay(f, ['a0', 'a1', 'a2', 'a3']);
    client.send({ kind: 'AdvancePhase' } as never);
    expect(intentIdsOn(f.lastSocket())).toHaveLength(1);
    f.lastSocket().sentRaw.length = 0;

    injectReplay(f, ['a0', 'a1'], { replacesStream: true });

    expect(intentIdsOn(f.lastSocket())).toEqual([]);
    expect(client.lifecycle().pendingIntentCount).toBe(0);
    expect(cleared).toEqual([{ matchId: 'm1', clearedPendingIntentCount: 1 }]);
  });

  it('tells of a rewind once, also when the stream is replaced again without one', () => {
    const f = makeMockSocketFactory();
    const replaced: unknown[] = [];
    const named: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('streamReplaced', (payload) => replaced.push(payload));
    client.on('wentBackTo', (to) => named.push(to));
    f.lastSocket().fireOpen();
    const back = (at: string) => ({ turn: 1, phase: 'movement', at });
    const first = back('2026-12-25T10:00:00.000Z');
    const second = back('2026-12-25T10:05:00.000Z');
    // A page opened after the rewind saw nothing go away.
    injectReplay(f, ['a0'], {
      streamGeneration: 'a'.repeat(32),
      wentBackTo: first,
    });
    expect(replaced).toEqual([]);
    expect(named).toEqual([first]);
    // Hidden information can replace a stream by itself.
    injectReplay(f, ['a0'], {
      streamGeneration: 'b'.repeat(32),
      wentBackTo: first,
    });
    // Going back to the same place again is another rewind.
    injectReplay(f, ['a0'], {
      streamGeneration: 'c'.repeat(32),
      replacesStream: true,
      wentBackTo: second,
    });
    const plain = { matchId: 'm1', clearedPendingIntentCount: 0 };
    expect(replaced).toEqual([plain, { ...plain, wentBackTo: second }]);
  });

  it('reads a ReplayStart with a field it does not know as if it were not there', () => {
    // What a page from before a new field does with it.
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const errors: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (event) => applied.push((event as { id: string }).id));
    client.on('error', (error) => errors.push(error));
    f.lastSocket().fireOpen();
    injectReplay(f, ['a0', 'a1'], { fromTomorrow: { turn: 2 } });
    expect(applied).toEqual(['a0', 'a1']);
    expect(errors).toEqual([]);
    expect(client.lifecycle().ready).toBe(true);
  });

  it('a ReplayStart without the marker keeps an unanswered intent and retries it with the same id (control for the rewind row)', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    f.lastSocket().fireOpen();
    injectReplay(f, ['a0', 'a1', 'a2', 'a3']);
    client.send({ kind: 'AdvancePhase' } as never);
    const [sentId] = intentIdsOn(f.lastSocket());
    f.lastSocket().sentRaw.length = 0;

    injectReplay(f, ['a0', 'a1']);

    expect(intentIdsOn(f.lastSocket())).toEqual([sentId]);
    expect(client.lifecycle().pendingIntentCount).toBe(1);
  });

  it.each([undefined, 'a'.repeat(32)])(
    'discards the old stream on a changed generation even without the push marker (previous %s)',
    (previous) => {
      const f = makeMockSocketFactory();
      const cleared: unknown[] = [];
      const applied: unknown[] = [];
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      client.on('streamReplaced', (notice) => cleared.push(notice));
      client.on('event', (event) => applied.push(event));
      f.lastSocket().fireOpen();
      injectReplay(f, ['a0', 'a1'], { streamGeneration: previous });
      client.send({ kind: 'AdvancePhase' });
      f.lastSocket().sentRaw.length = 0;
      injectReplay(f, ['b0'], { streamGeneration: 'b'.repeat(32) });
      expect(cleared).toEqual([
        { matchId: 'm1', clearedPendingIntentCount: 1 },
      ]);
      expect(applied.at(-1)).toMatchObject({ id: 'b0' });
      expect(intentIdsOn(f.lastSocket())).toEqual([]);
      expect(client.lifecycle().pendingIntentCount).toBe(0);
      client.close();
    },
  );

  it('quotes the original viewer head on retry and settles only the private, matching receipt', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const errors: unknown[] = [];
    client.on('error', (error) => errors.push(error));
    client.on('event', () => undefined);
    f.lastSocket().fireOpen();
    const streamGeneration = 'a'.repeat(32);
    injectReplay(f, ['a0', 'a1'], { streamGeneration });
    client.send({ kind: 'AdvancePhase' });
    const first = JSON.parse(f.lastSocket().sentRaw.at(-1)!);
    expect(first.expectedHead).toEqual({ streamGeneration, deliveryCursor: 1 });
    f.lastSocket().fireClose();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    const socket = f.lastSocket();
    socket.fireOpen();
    expect(JSON.parse(socket.sentRaw[0])).toMatchObject({
      kind: 'SessionJoin',
      streamGeneration,
      deliveryCursor: 1,
    });
    injectReplay(f, ['a0', 'a1', 'a2'], { streamGeneration });
    expect(JSON.parse(socket.sentRaw.at(-1)!)).toEqual(first);
    const ack = {
      kind: 'IntentAck',
      matchId: 'm1',
      ts: nowIsoForTest(),
      intentId: first.intentId,
    };
    socket.inject({ ...ack, matchId: 'other' });
    socket.inject({ ...ack, intentId: 'other' });
    expect(client.lifecycle().pendingIntentCount).toBe(1);
    socket.inject(ack);
    expect(client.lifecycle().pendingIntentCount).toBe(0);
    expect(errors).toEqual([]);
    client.close();
  });

  it('never infers a commit from an admission outage or retries a terminal internal error', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const socket = f.lastSocket();
    socket.fireOpen();
    injectReplay(f, ['a0'], { streamGeneration: 'a'.repeat(32) });
    const common = { matchId: 'm1', ts: nowIsoForTest() };
    const errors: unknown[] = [];
    client.on('error', (error) => errors.push(error));
    for (const confirmed of [false, true]) {
      client.send({ kind: 'AdvancePhase' });
      const { intentId } = JSON.parse(socket.sentRaw.at(-1)!);
      const failure = {
        ...common,
        kind: 'Error',
        code: 'INTERNAL_ERROR',
        intentId,
      };
      if (confirmed) {
        socket.inject({
          ...failure,
          code: 'STORE_FAILURE',
          recoveryAction: 'retry-committed-order',
        });
        socket.inject(failure);
      } else {
        socket.inject({
          ...failure,
          recoveryAction: 'retry-pending-admission',
        });
      }
      socket.sentRaw.length = 0;
      socket.inject({ ...common, kind: 'Heartbeat' });
      expect(intentIdsOn(socket)).toEqual([]);
      expect(client.lifecycle().pendingIntentCount).toBe(0);
    }
    expect(errors).toHaveLength(2);
    client.close();
  });

  it.each(['ack', 'terminal refusal', 'replacement'])(
    'retries only a confirmed pending commit on the heartbeat until %s',
    (finish) => {
      const f = makeMockSocketFactory();
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      const socket = f.lastSocket();
      const errors: unknown[] = [];
      client.on('error', (error) => errors.push(error));
      socket.fireOpen();
      const streamGeneration = 'a'.repeat(32);
      injectReplay(f, ['a0'], { streamGeneration });
      client.send({ kind: 'AdvancePhase' });
      const original = JSON.parse(socket.sentRaw.at(-1)!);
      client.send({ kind: 'AdvancePhase' });
      const { intentId } = original;
      const common = { matchId: 'm1', ts: nowIsoForTest() };
      const heartbeat = () => socket.inject({ ...common, kind: 'Heartbeat' });
      const failed = {
        ...common,
        kind: 'Error',
        code: 'STORE_FAILURE',
        intentId,
      };
      const retry = { ...failed, recoveryAction: 'retry-committed-order' };
      socket.sentRaw.length = 0;
      socket.inject({ ...retry, intentId: 'unknown' });
      heartbeat();
      expect(intentIdsOn(socket)).toEqual([]);
      socket.inject(retry);
      expect(client.lifecycle().pendingIntentCount).toBe(2);
      expect(intentIdsOn(socket)).toEqual([]);
      for (const code of [
        'RATE_LIMITED',
        'PROJECTION_REBUILDING',
        'MATCH_PAUSED',
      ]) {
        socket.inject({ ...failed, code });
        expect(client.lifecycle().pendingIntentCount).toBe(2);
      }
      heartbeat();
      expect(
        socket.sentRaw
          .map((wire) => JSON.parse(wire))
          .filter(({ kind }) => kind !== 'Heartbeat'),
      ).toEqual([original]);
      expect(errors).toEqual([]);
      if (finish === 'ack')
        socket.inject({ ...common, kind: 'IntentAck', intentId });
      else if (finish === 'terminal refusal') socket.inject(failed);
      else injectReplay(f, ['b0'], { streamGeneration: 'b'.repeat(32) });
      socket.inject(retry);
      heartbeat();
      expect(intentIdsOn(socket)).toEqual([intentId]);
      expect(client.lifecycle().pendingIntentCount).toBe(
        finish === 'replacement' ? 0 : 1,
      );
      expect(errors).toHaveLength(finish === 'terminal refusal' ? 1 : 0);
      client.close();
    },
  );

  it('settles a stale order before requesting the current projection', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    f.lastSocket().fireOpen();
    const streamGeneration = 'a'.repeat(32);
    injectReplay(f, ['a0'], { streamGeneration });
    client.send({ kind: 'AdvancePhase' });
    const socket = f.lastSocket();
    const [intentId] = intentIdsOn(socket);
    socket.sentRaw.length = 0;
    const stale = {
      kind: 'Error',
      matchId: 'm1',
      ts: nowIsoForTest(),
      intentId,
      code: 'STALE_BRANCH',
      reason: 'resync-to-active-head',
      recoveryAction: 'resync-to-active-head',
    };
    socket.inject(stale);
    socket.inject(stale);
    expect(client.lifecycle().pendingIntentCount).toBe(0);
    expect(socket.sentRaw.map((s) => JSON.parse(s))).toEqual([
      expect.objectContaining({ kind: 'SessionJoin', streamGeneration }),
    ]);
    client.close();
  });

  it('resyncs once for two stale orders received together and sends neither again', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const socket = f.lastSocket();
    socket.fireOpen();
    const streamGeneration = 'a'.repeat(32);
    injectReplay(f, ['a0'], { streamGeneration });
    client.send({ kind: 'AdvancePhase' });
    client.send({ kind: 'AdvancePhase' });
    const ids = intentIdsOn(socket);
    expect(ids).toHaveLength(2);
    socket.sentRaw.length = 0;
    for (const intentId of ids)
      socket.inject({
        kind: 'Error',
        matchId: 'm1',
        ts: nowIsoForTest(),
        code: 'STALE_BRANCH',
        intentId,
        reason: 'resync-to-active-head',
        recoveryAction: 'resync-to-active-head',
      });
    injectReplay(f, ['a0', 'a1'], { streamGeneration });
    expect(
      socket.sentRaw
        .map((raw) => JSON.parse(raw))
        .filter((frame) => frame.kind === 'SessionJoin'),
    ).toHaveLength(1);
    expect(intentIdsOn(socket)).toEqual([]);
    expect(client.lifecycle()).toMatchObject({
      ready: true,
      pendingIntentCount: 0,
    });
    client.close();
  });

  it('a replace-stream replay with nothing pending reports zero cleared intents', () => {
    const f = makeMockSocketFactory();
    const cleared: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('streamReplaced', (payload) => cleared.push(payload));
    f.lastSocket().fireOpen();
    injectReplay(f, ['a0', 'a1']);

    injectReplay(f, ['a0'], { replacesStream: true });

    expect(cleared).toEqual([{ matchId: 'm1', clearedPendingIntentCount: 0 }]);
  });

  it('applies a sequence-free redelivery once by identity', () => {
    const f = makeMockSocketFactory();
    const events: { id?: string }[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (e) => events.push(e as { id?: string }));

    f.lastSocket().fireOpen();
    finishReplay(f);
    events.length = 0;

    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      event: { id: 'same', type: 'phase_changed' },
    });
    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      event: { id: 'same', type: 'phase_changed' },
    });
    f.lastSocket().inject({
      kind: 'Event',
      matchId: 'm1',
      ts: new Date().toISOString(),
      event: { id: 'next', type: 'phase_changed' },
    });

    expect(events.map((event) => event.id)).toEqual(['same', 'next']);
  });

  it.each([
    { numbered: true, appliedPrefix: false },
    { numbered: true, appliedPrefix: true },
    { numbered: false, appliedPrefix: false },
    { numbered: false, appliedPrefix: true },
  ])(
    'recovers an interrupted replay exactly once in order (numbered=$numbered, appliedPrefix=$appliedPrefix)',
    ({ numbered, appliedPrefix }) => {
      const f = makeMockSocketFactory();
      const applied: string[] = [];
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      client.on('event', (event) => applied.push((event as { id: string }).id));
      const first = f.lastSocket();
      first.fireOpen();
      const ts = nowIsoForTest();
      const events = [
        'prefix',
        'chunk-1',
        'chunk-2',
        'queued-live',
        'tail',
      ].map((id) => ({ id, type: 'phase_changed' }));
      if (appliedPrefix) {
        finishReplay(f);
        first.inject({
          kind: 'Event',
          matchId: 'm1',
          ts,
          event: events[0],
          ...(numbered ? { deliverySequence: 0 } : {}),
        });
      }
      const prefix = appliedPrefix ? ['prefix'] : [];
      const start = {
        kind: 'ReplayStart',
        matchId: 'm1',
        ts,
        fromSeq: 0,
        totalEvents: 5,
      };
      first.inject(start);
      for (const index of [1, 2]) {
        first.inject({
          kind: 'ReplayChunk',
          matchId: 'm1',
          ts,
          events: [events[index]],
          ...(numbered ? { deliverySequences: [index] } : {}),
        });
      }
      first.inject({
        kind: 'Event',
        matchId: 'm1',
        ts,
        event: events[3],
        ...(numbered ? { deliverySequence: 3 } : {}),
      });
      expect(applied).toEqual(prefix);
      expect(deliveryAcksOn(first)).toEqual(
        numbered && appliedPrefix ? [0] : [],
      );
      first.fireClose();
      jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
      expect(f.socketsCreated).toBe(2);
      const second = f.lastSocket();
      second.fireOpen();
      const join = JSON.parse(second.sentRaw[0]) as { deliveryCursor?: number };
      expect(join.deliveryCursor).toBe(
        numbered && appliedPrefix ? 0 : undefined,
      );
      second.inject(start);
      const replayed = appliedPrefix ? events : events.slice(1);
      second.inject({
        kind: 'ReplayChunk',
        matchId: 'm1',
        ts,
        events: replayed,
        ...(numbered
          ? {
              deliverySequences: replayed.map((event) => events.indexOf(event)),
            }
          : {}),
      });
      expect(applied).toEqual(prefix);
      second.inject({ kind: 'ReplayEnd', matchId: 'm1', ts, toSeq: 4 });
      expect(applied).toEqual([
        ...prefix,
        'chunk-1',
        'chunk-2',
        'queued-live',
        'tail',
      ]);
      expect(client.isReady()).toBe(true);
      expect(client.lifecycle().blockedBySequenceCollision).toBe(false);
      client.close();
    },
  );

  it('marks a disconnected ready client unready until the replacement replay ends', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    f.lastSocket().fireOpen();
    finishReplay(f);
    expect(client.isReady()).toBe(true);
    f.lastSocket().fireClose();
    expect(client.isReady()).toBe(false);
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    f.lastSocket().fireOpen();
    expect(client.isReady()).toBe(false);
    finishReplay(f);
    expect(client.isReady()).toBe(true);
    client.close();
  });

  it('ignores messages from a closed socket before and after its replacement opens', () => {
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    client.on('event', (event) => applied.push(event));
    const old = f.lastSocket();
    old.fireOpen();
    finishReplay(f);
    old.fireClose();
    const closedState = client.lifecycle();
    old.inject({
      kind: 'Event',
      matchId: 'm1',
      ts: nowIsoForTest(),
      deliverySequence: 0,
      event: { id: 'stale' },
    });
    expect(applied).toEqual([]);
    expect(client.lifecycle()).toEqual(closedState);
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    f.lastSocket().fireOpen();
    finishReplay(f);
    const readyState = client.lifecycle();
    old.inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts: nowIsoForTest(),
      fromSeq: 0,
      totalEvents: 0,
    });
    old.inject({
      kind: 'Close',
      matchId: 'm1',
      ts: nowIsoForTest(),
      code: 'INTERNAL_ERROR',
    });
    expect(client.lifecycle()).toEqual(readyState);
    liveDeliveredEvent(f, 0, 0, 'current');
    expect(applied).toEqual([expect.objectContaining({ id: 'current' })]);
    client.close();
  });

  it('ignores repeated and stale closes without replacing a healthy socket or stopping its heartbeat', () => {
    const f = makeMockSocketFactory();
    const reconnects: unknown[] = [];
    const closes: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    client.on('reconnect', (info) => reconnects.push(info));
    client.on('close', (info) => closes.push(info));
    const old = f.lastSocket();
    old.fireOpen();
    old.fireClose();
    old.fireClose();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    const current = f.lastSocket();
    current.fireOpen();
    finishReplay(f);
    old.fireClose();
    expect(reconnects).toHaveLength(1);
    expect(closes).toHaveLength(1);
    expect(client.isReady()).toBe(true);
    expect(client.lifecycle().reconnectScheduled).toBe(false);
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    expect(f.socketsCreated).toBe(2);
    expect(
      current.sentRaw.map((raw) => JSON.parse(raw) as { kind: string }),
    ).toContainEqual(expect.objectContaining({ kind: 'Heartbeat' }));
    client.close();
  });

  it('deduplicates repeated chunks and blocks conflicting queued deliveries when replay drains', () => {
    const f = makeMockSocketFactory();
    const applied: unknown[] = [];
    const errors: unknown[] = [];
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (event) => applied.push(event));
    client.on('error', (error) => errors.push(error));
    f.lastSocket().fireOpen();
    const ts = nowIsoForTest();
    f.lastSocket().inject({
      kind: 'ReplayStart',
      matchId: 'm1',
      ts,
      fromSeq: 0,
      totalEvents: 3,
    });
    for (const id of ['original', 'original', 'conflict']) {
      f.lastSocket().inject({
        kind: 'ReplayChunk',
        matchId: 'm1',
        ts,
        events: [{ id }],
        deliverySequences: [0],
      });
    }
    f.lastSocket().inject({ kind: 'ReplayEnd', matchId: 'm1', ts, toSeq: 0 });
    expect(applied).toEqual([expect.objectContaining({ id: 'original' })]);
    expect(client.lifecycle().blockedBySequenceCollision).toBe(true);
    expect(client.isReady()).toBe(false);
    expect(errors).toContainEqual({
      code: 'PROTOCOL_VIOLATION',
      reason: 'sequence-collision',
    });
    client.close();
  });

  it('retries a failed replay application without repeating its successful prefix', () => {
    const f = makeMockSocketFactory();
    const applied: string[] = [];
    let rejectTail = true;
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('event', (event) => {
      const { id } = event as { id: string };
      if (id === 'tail' && rejectTail) throw new Error('projection failed');
      applied.push(id);
    });
    f.lastSocket().fireOpen();
    injectReplay(f, ['prefix', 'tail']);
    expect(applied).toEqual(['prefix']);
    expect(deliveryAcksOn(f.lastSocket())).toEqual([0]);
    rejectTail = false;
    injectReplay(f, ['prefix', 'tail']);
    expect(applied).toEqual(['prefix', 'tail']);
    expect(deliveryAcksOn(f.lastSocket())).toEqual([0, 1]);
    client.close();
  });

  it('schedules a reconnect on close', () => {
    const f = makeMockSocketFactory();
    const reconnectAttempts: { attempt: number; delayMs: number }[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: true },
    );
    client.on('reconnect', (info) =>
      reconnectAttempts.push(info as { attempt: number; delayMs: number }),
    );

    f.lastSocket().fireOpen();
    f.lastSocket().fireClose();

    expect(reconnectAttempts.length).toBe(1);
    expect(reconnectAttempts[0].attempt).toBe(1);

    // Advance the timer to trigger reconnect.
    jest.advanceTimersByTime(reconnectAttempts[0].delayMs);
    expect(f.socketsCreated).toBe(2);

    // Caller-initiated close should NOT schedule another reconnect.
    client.close();
    expect(reconnectAttempts.length).toBe(1);
  });

  it('does not reconnect when reconnect option is false', () => {
    const f = makeMockSocketFactory();
    const reconnectAttempts: unknown[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: false },
    );
    client.on('reconnect', (info) => reconnectAttempts.push(info));

    f.lastSocket().fireOpen();
    f.lastSocket().fireClose();
    expect(reconnectAttempts.length).toBe(0);
  });

  it.each([
    [undefined, 'Match closed'],
    ['AUTH_REJECTED', 'membership revoked'],
    ['UNKNOWN_MATCH', 'unknown-match'],
    ['MATCH_QUARANTINED', 'match-quarantined'],
  ])('does not reconnect after a Close with %s %s', (code, reason) => {
    const f = makeMockSocketFactory();
    const reconnectAttempts: unknown[] = [];
    const closeEvents: unknown[] = [];

    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory, reconnect: true },
    );
    client.on('reconnect', (info) => reconnectAttempts.push(info));
    client.on('close', (info) => closeEvents.push(info));

    f.lastSocket().fireOpen();
    f.lastSocket().inject({
      kind: 'Close',
      matchId: 'm1',
      ts: new Date().toISOString(),
      code,
      reason,
    });

    expect(closeEvents).toEqual([{ code, reason }]);
    jest.advanceTimersByTime(60_000);
    expect(reconnectAttempts).toHaveLength(0);
    expect(f.socketsCreated).toBe(1);
    client.close();
  });

  /** A client that caught up once, then lost its connection. */
  function droppedClient(token: string = 'tok') {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token },
      { socketFactory: f.factory },
    );
    const closes: unknown[] = [];
    client.on('close', (info) => closes.push(info));
    f.lastSocket().fireOpen();
    finishReplay(f);
    f.lastSocket().fireClose();
    return { f, client, closes };
  }

  it('goes on trying at a steady pace for as long as the server is away', () => {
    const { f, client, closes } = droppedClient();
    for (let failed = 1; failed <= 40; failed += 1) {
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      expect(f.socketsCreated).toBe(failed + 1);
      f.lastSocket().fireClose();
    }
    expect(client.lifecycle().reconnectScheduled).toBe(true);
    // Every drop is reported without a reason: none of them ends the match.
    expect(closes.every((info) => info === null)).toBe(true);
    client.close();
    jest.advanceTimersByTime(RECONNECT_MAX_MS * 3);
    expect(f.socketsCreated).toBe(41);
  });

  it.each([
    { kind: 'Concede', side: 'opponent', proposalOnly: true },
    { kind: 'Concede', side: 'opponent' },
    { kind: 'DeclineConcede', side: 'opponent' },
  ] as const)(
    'never repeats an unanswered $kind decision on reconnect',
    (decision) => {
      const f = makeMockSocketFactory();
      const client = connect(
        'ws://localhost/x',
        'm1',
        { playerId: 'p1', token: 'tok' },
        { socketFactory: f.factory },
      );
      f.lastSocket().fireOpen();
      finishReplay(f);
      client.send(decision);
      expect(client.lifecycle().pendingIntentCount).toBe(1);
      f.lastSocket().fireClose();
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      f.lastSocket().fireOpen();
      finishReplay(f);
      expect(f.lastSocket().sentRaw.join()).not.toContain(decision.kind);
      expect(client.lifecycle().pendingIntentCount).toBe(0);
      client.close();
    },
  );

  it('sends an unanswered order once more after many failed tries, under its own id', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const first = f.lastSocket();
    first.fireOpen();
    finishReplay(f);
    client.send({ kind: 'AdvancePhase' });
    first.fireClose();
    for (let failed = 1; failed <= 5; failed += 1) {
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      f.lastSocket().fireClose();
    }
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    f.lastSocket().fireOpen();
    const orders = (socket: { sentRaw: string[] }) =>
      socket.sentRaw
        .map((raw) => JSON.parse(raw) as { kind: string; intentId?: string })
        .filter((frame) => frame.kind === 'Intent')
        .map((frame) => frame.intentId);
    // Not before the replay had its chance to answer it.
    expect(orders(f.lastSocket())).toEqual([]);
    finishReplay(f);
    expect(orders(first)).toHaveLength(1);
    expect(orders(f.lastSocket())).toEqual(orders(first));
    client.close();
  });

  it('goes on trying past sockets that never open, and then sends the waiting order', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const first = f.lastSocket();
    first.fireOpen();
    finishReplay(f);
    client.send({ kind: 'AdvancePhase' });
    first.fireClose();
    // One wait and one limit bring at least one new socket each time.
    const hung = [];
    for (let round = 1; round <= 10; round += 1) {
      const before = f.socketsCreated;
      jest.advanceTimersByTime(RECONNECT_MAX_MS + SOCKET_OPEN_TIMEOUT_MS);
      expect(f.socketsCreated).toBeGreaterThan(before);
      hung.push(f.lastSocket());
    }
    // Opens just in time, and is then held to the longer limit.
    while (f.lastSocket() === hung.at(-1)) jest.advanceTimersByTime(100);
    const next = f.lastSocket();
    const tries = f.socketsCreated;
    jest.advanceTimersByTime(SOCKET_OPEN_TIMEOUT_MS - 200);
    next.fireOpen();
    finishReplay(f);
    for (const socket of hung) {
      socket.onopen?.({});
      socket.onclose?.({});
    }
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(f.socketsCreated).toBe(tries);
    expect(next.readyState).toBe(1);
    const orders = (socket: { sentRaw: string[] }) =>
      socket.sentRaw
        .map((raw) => JSON.parse(raw) as { kind: string; intentId?: string })
        .filter((frame) => frame.kind === 'Intent')
        .map((frame) => frame.intentId);
    expect(orders(first)).toHaveLength(1);
    expect(orders(next)).toEqual(orders(first));
    expect(hung.flatMap(({ sentRaw }) => sentRaw)).toEqual([]);
    client.close();
  });

  it('is catching up, not reconnecting, from the new socket until its replay ends', () => {
    const { f, client } = droppedClient();
    expect(client.lifecycle().reconnectScheduled).toBe(true);
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    const told = jest.fn();
    client.on('lifecycle', told);
    f.lastSocket().fireOpen();
    expect(told).toHaveBeenLastCalledWith(
      expect.objectContaining({ ready: false, reconnectScheduled: false }),
    );
    finishReplay(f);
    expect(client.lifecycle().ready).toBe(true);
    client.close();
  });

  it('gives up a socket that hangs while connecting when the player asks', () => {
    const { f, client } = droppedClient();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    const hanging = f.lastSocket();
    hanging.readyState = 0;
    jest.advanceTimersByTime(5_000);
    client.reconnectNow();
    expect(f.socketsCreated).toBe(3);
    expect(hanging.readyState).toBe(3);

    // Open and catching up is left alone, and so is a working connection.
    jest.advanceTimersByTime(5_000);
    client.reconnectNow();
    f.lastSocket().fireOpen();
    finishReplay(f);
    client.reconnectNow();
    expect(f.socketsCreated).toBe(3);
    expect(client.isReady()).toBe(true);
    client.close();
  });

  it.each([
    ['INTERNAL_ERROR', 'runtime-unavailable'],
    ['INTERNAL_ERROR', 'membership verification unavailable'],
    ['PROTOCOL_VIOLATION', 'session-join-timeout'],
  ])('tries again after a Close with %s %s', (code, reason) => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    const closes: unknown[] = [];
    client.on('close', (info) => closes.push(info));
    f.lastSocket().fireOpen();
    f.lastSocket().inject({
      kind: 'Close',
      matchId: 'm1',
      ts: nowIsoForTest(),
      code,
      reason,
    });
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    expect(f.socketsCreated).toBe(2);
    expect(closes).toEqual([null]);
    client.close();
  });

  it('says that the match could not be loaded until a try succeeds', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    f.lastSocket().fireOpen();
    f.lastSocket().inject({
      kind: 'Close',
      matchId: 'm1',
      ts: nowIsoForTest(),
      code: 'INTERNAL_ERROR',
      reason: MATCH_LOAD_FAILED,
    });
    expect(client.lifecycle().loadFailed).toBe('retrying');
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    f.lastSocket().fireOpen();
    expect(client.lifecycle().loadFailed).toBe('retrying');
    finishReplay(f);
    expect(client.isReady()).toBe(true);
    expect(client.lifecycle().loadFailed).toBe(false);
    client.close();
  });

  it('calls a match damaged after three unreadable answers in a row, and goes on trying', () => {
    const f = makeMockSocketFactory();
    const client = connect(
      'ws://localhost/x',
      'm1',
      { playerId: 'p1', token: 'tok' },
      { socketFactory: f.factory },
    );
    /** The server answers the newest try; the client then tries again. */
    const answer = (reason: string) => {
      const socket = f.lastSocket();
      socket.fireOpen();
      socket.inject({
        kind: 'Close',
        matchId: 'm1',
        ts: nowIsoForTest(),
        code: 'INTERNAL_ERROR',
        reason,
      });
      const { loadFailed } = client.lifecycle();
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      expect(f.lastSocket()).not.toBe(socket);
      return loadFailed;
    };
    expect(
      [
        MATCH_RECORD_UNREADABLE,
        MATCH_RECORD_UNREADABLE,
        MATCH_LOAD_FAILED,
        MATCH_RECORD_UNREADABLE,
        MATCH_RECORD_UNREADABLE,
        MATCH_RECORD_UNREADABLE,
        MATCH_RECORD_UNREADABLE,
      ].map(answer),
    ).toEqual([
      'retrying',
      'retrying',
      'retrying',
      'retrying',
      'retrying',
      'damaged',
      'damaged',
    ]);
    f.lastSocket().fireOpen();
    finishReplay(f);
    expect(client.isReady()).toBe(true);
    expect(client.lifecycle().loadFailed).toBe(false);
    client.close();
  });

  it('stops when the server refuses the sign-in, and says so', () => {
    const { f, client, closes } = droppedClient('tok');
    client.send({ kind: 'AdvancePhase' });
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    expect(f.socketsCreated).toBe(2);
    f.lastSocket().fireOpen();
    f.lastSocket().fireClose(WS_SIGN_IN_REFUSED);
    jest.advanceTimersByTime(RECONNECT_MAX_MS * 3);
    expect(f.socketsCreated).toBe(2);
    expect(closes.at(-1)).toEqual({
      code: SIGN_IN_REFUSED,
      reason: 'The server did not accept your sign-in.',
    });
    // Orders wait for the replay, so the refused socket carried none.
    expect(intentIdsOn(f.lastSocket())).toEqual([]);
  });

  it('stops when the sign-in has expired, and says so', () => {
    const token = encodeTokenForWire({
      playerId: 'pid_2NEpo7TZRRrLZSi2U',
      issuedAt: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-01-02T00:00:00.000Z',
      publicKey: 'key',
      signature: 'signature',
    });
    const { f, closes } = droppedClient(token);
    jest.advanceTimersByTime(RECONNECT_MAX_MS * 3);
    expect(f.socketsCreated).toBe(1);
    expect(closes).toEqual([
      null,
      { code: SIGN_IN_EXPIRED, reason: 'Your sign-in has expired.' },
    ]);
  });
});
