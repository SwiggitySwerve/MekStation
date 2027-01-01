/**
 * The campaign transport reconnects by itself after a close nobody asked
 * for, rejoins from the last event it saw, and stops when the server said
 * something retrying cannot change.
 */

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';

import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  RECONNECT_INITIAL_MS,
  RECONNECT_MAX_MS,
  SOCKET_OPEN_TIMEOUT_MS,
} from '@/types/multiplayer/Protocol';

const ts = '2026-12-24T00:00:00.000Z';

function harness(wireToken = 'token', playerId = 'guest') {
  const sockets: (ICampaignSyncWebSocket & { sent: string[] })[] = [];
  const transport = connectCampaignSyncTransport({
    expectedCampaignId: 'c1',
    matchId: 'm1',
    role: 'guest',
    playerId,
    wireToken,
    roomCode: 'ABC234',
    socketFactory: () => {
      const socket = {
        sent: [] as string[],
        readyState: 0,
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send(data: string) {
          socket.sent.push(data);
        },
        close() {
          socket.readyState = 3;
        },
      } as ICampaignSyncWebSocket & { sent: string[] };
      sockets.push(socket);
      return socket;
    },
  });
  const latest = () => sockets[sockets.length - 1]!;
  const open = () => {
    latest().readyState = 1;
    latest().onopen?.({});
  };
  const drop = (socket = latest()) => {
    socket.readyState = 3;
    socket.onclose?.({});
  };
  const inject = (message: unknown) =>
    latest().onmessage?.({ data: JSON.stringify(message) });
  const sent = (socket = latest()) =>
    socket.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
  return { transport, sockets, latest, open, drop, inject, sent };
}

const snapshot = (revision: number) => ({
  kind: 'CampaignSnapshot',
  matchId: 'm1',
  ts,
  event: {
    type: 'CampaignSnapshotPublished',
    campaignId: 'c1',
    sequence: -1,
    ts,
    authorPlayerId: 'host',
    scope: 'campaign',
    payload: {
      matchId: 'm1',
      revision,
      state: createEmptyCampaignState('c1'),
    },
  },
});

const dayEvent = (sequence: number) => ({
  kind: 'CampaignEvent',
  matchId: 'm1',
  ts,
  event: {
    type: 'CampaignDayAdvanced',
    campaignId: 'c1',
    sequence,
    ts,
    authorPlayerId: 'host',
    scope: 'campaign',
    payload: { newDay: sequence },
  },
});

describe('campaign transport reconnect', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('reconnects with growing bounded waits and stays the active transport', () => {
    // The longest wait each time.
    jest.spyOn(Math, 'random').mockReturnValue(1);
    const h = harness();
    const closed = jest.fn();
    const states: boolean[] = [];
    h.transport.onClose?.(closed);
    h.transport.onReconnecting?.((value) => states.push(value));
    h.open();

    let wait = RECONNECT_INITIAL_MS;
    for (let attempt = 1; attempt <= 9; attempt += 1) {
      h.drop();
      jest.advanceTimersByTime(wait - 1);
      expect(h.sockets).toHaveLength(attempt);
      jest.advanceTimersByTime(1);
      expect(h.sockets).toHaveLength(attempt + 1);
      wait = Math.min(wait * 2, RECONNECT_MAX_MS);
    }
    expect(wait).toBe(RECONNECT_MAX_MS);
    h.open();

    expect(states).toEqual([true, false]);
    expect(closed).not.toHaveBeenCalled();
    expect(getActiveCampaignSyncTransport('m1')).toBe(h.transport);
  });

  it('retries a failed guest view, then repeats only the receipt when its answer is lost', async () => {
    const h = harness();
    const held = Promise.withResolvers<boolean>();
    const apply = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockReturnValueOnce(held.promise);
    h.transport.installGuestViewApplier?.(apply);
    const observe = jest.fn();
    h.transport.onFrame(observe);
    h.open();
    const view = { ...dayEvent(7), viewId: 'view-a' };
    const applied = () =>
      h.sent().filter((frame) => frame.kind === 'CampaignViewApplied');
    h.inject(view);
    await jest.advanceTimersByTimeAsync(0);
    expect(
      h.sent().filter((frame) => frame.kind === 'CampaignAck'),
    ).toHaveLength(0);
    expect(h.transport.lastSeq()).toBe(-1);
    expect(applied()).toEqual([]);
    h.inject(view);
    h.inject(view);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(applied()).toEqual([]);
    held.resolve(true);
    await jest.advanceTimersByTimeAsync(0);
    h.inject(view);
    expect(applied()).toEqual(
      Array(2).fill(
        expect.objectContaining({
          campaignId: 'c1',
          matchId: 'm1',
          playerId: 'guest',
          viewId: 'view-a',
        }),
      ),
    );
    expect(observe).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(h.transport.lastSeq()).toBe(7);
  });

  describe('what the connection says about the guest’s campaign', () => {
    const refresh = (viewId: string) => ({
      kind: 'CampaignForcesChanged',
      matchId: 'm1',
      ts,
      viewId,
    });
    const setup = (apply = jest.fn().mockResolvedValue(true)) => {
      const h = harness();
      h.transport.installGuestViewApplier?.(apply);
      const told: string[] = [];
      h.transport.onGuestDelivery?.((delivery) => told.push(delivery));
      h.open();
      const say = async (message: unknown) => {
        h.inject(message);
        await jest.advanceTimersByTimeAsync(0);
        return h.transport.guestDelivery?.();
      };
      const reopen = () => {
        h.drop();
        jest.advanceTimersByTime(RECONNECT_MAX_MS);
        h.open();
        return h.transport.guestDelivery?.();
      };
      return { ...h, apply, told, say, reopen };
    };
    const heartbeat = { kind: 'Heartbeat', matchId: 'm1', ts };
    const back = { kind: 'MatchResumed', matchId: 'm1', ts };

    it('is current once the opening baseline is installed, and after a rejoin only with the refresh behind what it missed', async () => {
      const h = setup();
      expect(await h.say({ ...snapshot(4), viewId: 'a' })).toBe('current');
      expect(h.reopen()).toBe('waiting');
      expect(await h.say({ ...snapshot(80), viewId: 'b' })).toBe('waiting');
      expect(await h.say({ ...dayEvent(81), viewId: 'c' })).toBe('waiting');
      expect(await h.say(refresh('d'))).toBe('current');
      expect(h.told).toEqual(['waiting', 'current', 'waiting', 'current']);
    });

    it('waits from the arrival of a view until its installation, however often that fails', async () => {
      const h = setup();
      await h.say({ ...snapshot(4), viewId: 'a' });
      h.apply.mockResolvedValue(false);
      const next = { ...dayEvent(5), viewId: 'b' };
      expect(await h.say(next)).toBe('waiting');
      expect(await h.say(next)).toBe('waiting');
      // A sign of life of the server, or of its game master, installs nothing.
      expect(await h.say(heartbeat)).toBe('waiting');
      expect(await h.say(back)).toBe('waiting');
      h.apply.mockResolvedValue(true);
      expect(await h.say(next)).toBe('current');
    });

    it('is not connected to the session by the beats of a server that refused the join', async () => {
      const h = setup();
      await h.say({
        kind: 'Error',
        code: 'UNKNOWN_MATCH',
        reason: 'unknown-room-code',
        matchId: 'm1',
        ts,
      });
      expect(await h.say(heartbeat)).toBe('waiting');
    });

    it('is not told of a view that a replaced connection installs late', async () => {
      const held = Promise.withResolvers<boolean>();
      const h = setup();
      await h.say({ ...snapshot(4), viewId: 'a' });
      h.apply.mockReturnValue(held.promise);
      await h.say(refresh('late'));
      expect(h.reopen()).toBe('waiting');
      held.resolve(true);
      await jest.advanceTimersByTimeAsync(0);
      expect(h.transport.guestDelivery?.()).toBe('waiting');
    });

    it.each([
      ['says that its game master is there', back],
      ['only beats', heartbeat],
      ['sends an event', dayEvent(5)],
    ])(
      'never waits for a receipt of an older server that %s',
      async (_name, sign) => {
        const h = setup();
        expect(h.transport.guestDelivery?.()).toBe('waiting');
        expect(await h.say(snapshot(4))).toBe('unconfirmed');
        expect(h.reopen()).toBe('waiting');
        expect(await h.say(sign)).toBe('unconfirmed');
        expect(h.apply).not.toHaveBeenCalled();
      },
    );
  });

  it('never advances the cursor from a repeated receipt identifier', async () => {
    const h = harness();
    const install = jest.fn().mockResolvedValue(true);
    h.transport.installGuestViewApplier?.(install);
    h.open();
    h.inject({ ...snapshot(14), viewId: 'installed' });
    await jest.advanceTimersByTimeAsync(0);
    h.inject({ ...snapshot(74), viewId: 'installed' });
    expect(install).toHaveBeenCalledTimes(1);
    expect(h.transport.lastSeq()).toBe(14);
  });

  it('a lost guest view is missing at rejoin even if observed, and a late result cannot acknowledge it on a new socket', async () => {
    const h = harness();
    const held = Promise.withResolvers<boolean>();
    h.transport.installGuestViewApplier?.(() => held.promise);
    h.open();
    h.inject(snapshot(3));
    h.inject({ ...dayEvent(7), viewId: 'view-7' });
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    expect(h.sent()[0]).toMatchObject({
      kind: 'CampaignJoin',
      guestViews: true,
      lastSeq: 3,
    });
    held.resolve(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(h.sent()).toHaveLength(1);
  });

  it('resumes at 14 after a failed gap snapshot, then at 74 only after installing its replacement', async () => {
    const h = harness();
    const apply = jest
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    h.transport.installGuestViewApplier?.(apply);
    h.open();
    h.inject({ ...snapshot(14), viewId: 'initial' });
    await jest.advanceTimersByTimeAsync(0);
    h.inject({ ...snapshot(74), viewId: 'failed' });
    await jest.advanceTimersByTimeAsync(0);
    expect(h.transport.lastSeq()).toBe(14);
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    expect(h.sent()[0]).toMatchObject({
      kind: 'CampaignJoin',
      guestViews: true,
      lastSeq: 14,
    });
    h.inject({ ...snapshot(74), viewId: 'replacement' });
    await jest.advanceTimersByTimeAsync(0);
    expect(h.transport.lastSeq()).toBe(74);
    h.drop();
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    expect(h.sockets).toHaveLength(3);
    h.open();
    expect(h.sent()[0]).toMatchObject({
      kind: 'CampaignJoin',
      guestViews: true,
      lastSeq: 74,
    });
  });

  it.each([
    ['confirmed', { viewId: 'reset' }],
    ['older-server', {}],
  ])(
    'rejoins from where a %s opening put the guest back, never from the history it replaced',
    async (_name, tag) => {
      const h = harness();
      h.transport.installGuestViewApplier?.(() => true);
      h.open();
      h.inject({ ...snapshot(40), viewId: 'before' });
      await jest.advanceTimersByTimeAsync(0);
      const rejoin = () => {
        h.drop();
        jest.advanceTimersByTime(RECONNECT_MAX_MS);
        h.open();
        return h.sent()[0].lastSeq;
      };
      expect(rejoin()).toBe(40);
      h.inject({ ...snapshot(0), ...tag });
      await jest.advanceTimersByTimeAsync(0);
      // The replaced socket can still deliver what it had on the way.
      h.sockets[0].onmessage?.({ data: JSON.stringify(dayEvent(41)) });
      expect(rejoin()).toBe(0);
      h.inject({ ...dayEvent(3), viewId: 'after' });
      await jest.advanceTimersByTimeAsync(0);
      expect(rejoin()).toBe(3);
    },
  );

  it('keeps a join baseline pending for the guest page and never confirms after revocation', async () => {
    const h = harness();
    h.open();
    const initial = { ...snapshot(4), viewId: 'join' };
    h.inject(initial);
    h.inject(initial);
    expect(h.sent()).toHaveLength(1);
    const held = Promise.withResolvers<boolean>();
    const apply = jest
      .fn()
      .mockResolvedValueOnce(true)
      .mockReturnValueOnce(held.promise);
    h.transport.installGuestViewApplier?.(apply);
    await jest.advanceTimersByTimeAsync(0);
    expect(h.sent().at(-1)).toMatchObject({
      kind: 'CampaignViewApplied',
      viewId: 'join',
    });
    h.inject({ ...dayEvent(5), viewId: 'unsafe' });
    h.inject({
      kind: 'Error',
      code: 'AUTH_REJECTED',
      reason: 'membership-revoked',
      ts,
      matchId: 'm1',
    });
    held.resolve(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(
      h.sent().filter((message) => message.kind === 'CampaignViewApplied'),
    ).toHaveLength(1);
  });

  it('rejoins from the baseline revision, then from the last event', () => {
    const h = harness();
    h.open();
    h.inject(snapshot(4));
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    expect(h.sent()[0]).toMatchObject({ kind: 'CampaignJoin', lastSeq: 4 });

    h.inject(dayEvent(7));
    h.drop();
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    h.open();
    expect(h.sent()[0]).toMatchObject({ kind: 'CampaignJoin', lastSeq: 7 });
  });

  it('sends a command queued while disconnected once, after the rejoin', () => {
    const h = harness();
    h.open();
    h.drop();
    h.transport.sendDecision('proposal-1', 'approve');
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    h.drop();
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    h.open();

    const decisions = h.sockets
      .flatMap((socket) => h.sent(socket))
      .filter((frame) => frame.kind === 'CampaignDecision');
    expect(decisions).toHaveLength(1);
    expect(h.sent(h.sockets[1]).map((frame) => frame.kind)).toEqual([
      'CampaignJoin',
      'CampaignDecision',
    ]);
  });

  it('tells in-flight waiters about the drop once, not about each failed retry', () => {
    const h = harness();
    const errors = jest.fn();
    h.transport.onError(errors);
    h.open();
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.latest().onerror?.({});
    h.drop();
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it('ignores what an old socket does after it was replaced', () => {
    const h = harness();
    h.open();
    const old = h.latest();
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    const closed = jest.fn();
    h.transport.onClose?.(closed);
    old.onclose?.({});
    jest.advanceTimersByTime(RECONNECT_MAX_MS);

    expect(h.sockets).toHaveLength(2);
    expect(closed).not.toHaveBeenCalled();
    expect(getActiveCampaignSyncTransport('m1')).toBe(h.transport);
  });

  const heartbeat = { kind: 'Heartbeat', matchId: 'm1', ts };
  /** A socket the server has beaten on, as every current server does. */
  const beating = () => {
    const h = harness();
    h.open();
    h.inject(heartbeat);
    return h;
  };

  it('gives up a silent socket without waiting for its close, once', () => {
    const h = beating();
    const errors = jest.fn();
    const states: boolean[] = [];
    h.transport.onError(errors);
    h.transport.onReconnecting?.((value) => states.push(value));
    const dead = h.latest();

    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(states).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(dead.readyState).toBe(3);
    expect(states).toEqual([true]);
    h.transport.sendDecision('proposal-1', 'approve');
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    dead.onclose?.({});
    dead.onmessage?.({ data: JSON.stringify(dayEvent(9)) });
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    h.inject(heartbeat);

    expect(h.sockets).toHaveLength(2);
    expect(states).toEqual([true, false]);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(h.transport.lastSeq()).toBe(-1);
    expect(h.sent().map((frame) => frame.kind)).toEqual([
      'CampaignJoin',
      'CampaignDecision',
      'Heartbeat',
    ]);
  });

  it('keeps a socket that goes on hearing frames of any kind', () => {
    const h = beating();
    for (let sequence = 1; sequence <= 12; sequence += 1) {
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
      h.inject(dayEvent(sequence));
    }
    expect(h.sockets).toHaveLength(1);
  });

  it('times the replacement socket from its open', () => {
    const h = beating();
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.open();
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS + RECONNECT_MAX_MS);
    expect(h.sockets).toHaveLength(3);
  });

  it('gives up an open socket that never hears anything, and reconnects', () => {
    const h = harness();
    // Counted from the opening, not from the socket's creation.
    jest.advanceTimersByTime(SOCKET_OPEN_TIMEOUT_MS - 1);
    h.open();
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(h.latest().readyState).toBe(1);
    jest.advanceTimersByTime(1);
    expect(h.latest().readyState).toBe(3);
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    expect(h.sockets).toHaveLength(2);
  });

  it('gives up a socket that never opens and keeps retrying', () => {
    const h = harness();
    const states: boolean[] = [];
    h.transport.onReconnecting?.((value) => states.push(value));
    h.open();
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    h.transport.sendDecision('proposal-1', 'approve');
    const hung = h.latest();
    jest.advanceTimersByTime(SOCKET_OPEN_TIMEOUT_MS + RECONNECT_INITIAL_MS * 2);
    expect(h.sockets).toHaveLength(3);
    jest.advanceTimersByTime(SOCKET_OPEN_TIMEOUT_MS + RECONNECT_INITIAL_MS * 4);
    expect(h.sockets).toHaveLength(4);
    expect(states).toEqual([true]);

    h.open();
    hung.onopen?.({});
    hung.onclose?.({});
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(h.sockets).toHaveLength(4);
    expect(states).toEqual([true, false]);
    expect(hung.sent).toEqual([]);
    expect(h.sent().slice(0, 2)).toMatchObject([
      { kind: 'CampaignJoin' },
      { kind: 'CampaignDecision' },
    ]);
  });

  it('keeps what waits for a first socket that never opens, and alarms nobody', () => {
    const h = harness();
    const errors = jest.fn();
    h.transport.onError(errors);
    h.transport.sendDecision('proposal-1', 'approve');
    jest.advanceTimersByTime(SOCKET_OPEN_TIMEOUT_MS + RECONNECT_INITIAL_MS);
    expect(h.sockets).toHaveLength(2);
    h.open();
    // It is still sent, so whoever waits for the answer must not be told no.
    expect(errors).not.toHaveBeenCalled();
    expect(h.sent().map((frame) => frame.kind)).toEqual([
      'CampaignJoin',
      'CampaignDecision',
    ]);
  });

  it('tries at once when the browser comes back online', () => {
    const h = harness();
    h.open();
    h.drop();
    window.dispatchEvent(new Event('online'));
    expect(h.sockets).toHaveLength(2);
    h.open();
    h.inject(heartbeat);
    window.dispatchEvent(new Event('online'));
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    expect(h.sockets).toHaveLength(2);
  });

  it('leaves no timer behind after close()', () => {
    const h = beating();
    h.transport.close();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not reconnect a refused socket that then goes silent', () => {
    const h = beating();
    const closed = jest.fn();
    h.transport.onClose?.(closed);
    h.inject({
      kind: 'Error',
      matchId: 'm1',
      ts,
      code: 'AUTH_REJECTED',
      reason: 'membership-revoked',
    });
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
    expect(h.sockets).toHaveLength(1);
  });

  it('does not retry after close()', () => {
    const h = harness();
    h.open();
    h.drop();
    h.transport.close();
    jest.advanceTimersByTime(RECONNECT_MAX_MS * 2);
    expect(h.sockets).toHaveLength(1);
    expect(getActiveCampaignSyncTransport('m1')).toBeNull();
  });

  it.each([
    ['Close', 'CAMPAIGN_SESSION_ENDED', 'host-ended-session'],
    ['Error', 'AUTH_REJECTED', 'membership-revoked'],
    ['Error', 'AUTH_REJECTED', 'no-active-membership'],
    ['Error', 'AUTH_REJECTED', 'campaign-gm-seat-taken'],
    ['Error', 'AUTH_REJECTED', 'campaign-tactical-seats-full'],
    ['Close', 'AUTH_REJECTED', 'player-mismatch'],
    ['Close', 'UNKNOWN_MATCH', 'unknown-campaign-match'],
    ['Close', 'UNKNOWN_MATCH', 'wrong-match'],
  ])('does not retry after %s %s %s', (kind, code, reason) => {
    const h = harness();
    const closed = jest.fn();
    h.transport.onClose?.(closed);
    h.open();
    h.inject({ kind, matchId: 'm1', ts, code, reason });
    h.drop();
    jest.advanceTimersByTime(RECONNECT_MAX_MS * 2);
    expect(h.sockets).toHaveLength(1);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(getActiveCampaignSyncTransport('m1')).toBeNull();
  });

  it('retries after a server error that a later join can get past', () => {
    const h = harness();
    h.open();
    h.inject({
      kind: 'Close',
      matchId: 'm1',
      ts,
      code: 'INTERNAL_ERROR',
      reason: 'dispatch-failed',
    });
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    expect(h.sockets).toHaveLength(2);

    // A rejoin refused without a close: the socket is dropped and retried.
    h.open();
    h.inject({
      kind: 'Error',
      matchId: 'm1',
      ts,
      code: 'UNKNOWN_MATCH',
      reason: 'unknown-room-code',
    });
    expect(h.latest().readyState).toBe(3);
    h.drop();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS * 2);
    expect(h.sockets).toHaveLength(3);
  });

  it('does not retry with a credential that has expired', () => {
    const h = harness(
      encodeTokenForWire({
        playerId: 'pid_2NEpo7TZRRrLZSi2U',
        issuedAt: '2020-01-01T00:00:00.000Z',
        expiresAt: '2020-01-02T00:00:00.000Z',
        publicKey: 'key',
        signature: 'signature',
      }),
    );
    h.open();
    h.drop();
    jest.advanceTimersByTime(RECONNECT_MAX_MS * 2);
    expect(h.sockets).toHaveLength(1);
    expect(getActiveCampaignSyncTransport('m1')).toBeNull();
  });

  describe('a sign-in renewed in storage', () => {
    const HOST = 'pid_2NEpo7TZRRrLZSi2U';
    const OTHER = 'pid_ABCDEFGHJKLMNPQRSTUVWXY';
    const bearer = (expiresAt: number, playerId = HOST) =>
      encodeTokenForWire({
        playerId,
        issuedAt: new Date(expiresAt - 120_000).toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        publicKey: 'key',
        signature: 'signature',
      });
    const store = (wireToken: string, playerId = HOST) =>
      storeCoopCampaignToken({
        matchId: 'm1',
        playerId,
        wireToken,
        displayName: 'Host',
      });
    const rejoinToken = (h: ReturnType<typeof harness>) => {
      h.drop();
      jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
      h.open();
      return h.sent()[0]?.token;
    };

    afterEach(() => {
      window.sessionStorage.clear();
      window.localStorage.clear();
    });

    it('is offered by the next socket', () => {
      const old = bearer(Date.now() + 60_000);
      const renewed = bearer(Date.now() + 600_000);
      const h = harness(old, HOST);
      h.open();
      store(renewed);
      expect(rejoinToken(h)).toBe(renewed);
    });

    it.each([
      ['another player', () => bearer(Date.now() + 600_000, OTHER), OTHER],
      ['an earlier expiry', () => bearer(Date.now() + 30_000), HOST],
    ])('is not offered when it has %s', (_name, stored, playerId) => {
      const old = bearer(Date.now() + 60_000);
      const h = harness(old, HOST);
      h.open();
      store(stored(), playerId);
      expect(rejoinToken(h)).toBe(old);
    });

    it('reaches a host whose connection dropped after the old one ran out', () => {
      rememberHostedCoopMatch('m1', HOST);
      const h = harness(bearer(Date.now() + 1000), HOST);
      const closed = jest.fn();
      h.transport.onClose?.(closed);
      h.open();
      jest.advanceTimersByTime(2000);
      h.drop();
      // No socket is opened with a bearer the server would refuse.
      jest.advanceTimersByTime(RECONNECT_MAX_MS * 3);
      expect(h.sockets).toHaveLength(1);
      expect(closed).not.toHaveBeenCalled();

      const renewed = bearer(Date.now() + 600_000);
      store(renewed);
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      expect(h.sockets).toHaveLength(2);
      h.open();
      expect(h.sent()[0]?.token).toBe(renewed);
    });
  });
});
