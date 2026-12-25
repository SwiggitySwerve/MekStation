import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';

import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  MAX_BUFFERED_BYTES,
  ServerMatchBroadcaster,
} from '../ServerMatchBroadcaster';
import { ServerMatchSocketLifecycle } from '../ServerMatchSocketLifecycle';

interface IRecordedSend {
  payload: string;
  parsed: IServerMessage;
}

function makeMockSocket(bufferedAmount = 0): IMatchSocket & {
  sent: IRecordedSend[];
  closeCount: number;
} {
  const sent: IRecordedSend[] = [];
  let closeCount = 0;

  return {
    // Saturated by default in the backpressure row below, healthy
    // everywhere else. Absent would read as "no signal", which is a
    // different case and is covered in the broadcaster's own suite.
    bufferedAmount,
    send(data: string) {
      sent.push({
        payload: data,
        parsed: JSON.parse(data) as IServerMessage,
      });
    },
    close() {
      closeCount += 1;
    },
    get readyState() {
      return closeCount > 0 ? 3 : 1;
    },
    sent,
    get closeCount() {
      return closeCount;
    },
  };
}

function makeLifecycle(onLastSocketDropped = jest.fn()): {
  broadcaster: ServerMatchBroadcaster;
  lifecycle: ServerMatchSocketLifecycle;
  onLastSocketDropped: jest.Mock;
} {
  const broadcaster = new ServerMatchBroadcaster();
  return {
    broadcaster,
    lifecycle: new ServerMatchSocketLifecycle({
      matchId: 'match-lifecycle',
      broadcaster,
      onLastSocketDropped,
    }),
    onLastSocketDropped,
  };
}

describe('ServerMatchSocketLifecycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('attaches sockets, registers them for broadcast, and reattach does not leak heartbeat timers', () => {
    const { broadcaster, lifecycle } = makeLifecycle();
    const socket = makeMockSocket();

    lifecycle.attach(socket, 'p1');
    lifecycle.attach(socket, 'p1');

    expect(lifecycle.count()).toBe(1);
    broadcaster.broadcast({
      kind: 'MatchResumed',
      matchId: 'match-lifecycle',
      ts: '2026-04-29T00:00:00.000Z',
    });

    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);

    expect(socket.sent.map((send) => send.parsed.kind)).toEqual([
      'MatchResumed',
      'Heartbeat',
    ]);
  });

  it('detaches idempotently and removes the socket from broadcaster fan-out', () => {
    const { broadcaster, lifecycle, onLastSocketDropped } = makeLifecycle();
    const socket = makeMockSocket();

    lifecycle.attach(socket, 'p1');
    lifecycle.detach(socket);
    lifecycle.detach(socket);

    broadcaster.broadcast({
      kind: 'MatchResumed',
      matchId: 'match-lifecycle',
      ts: '2026-04-29T00:00:00.000Z',
    });

    expect(lifecycle.count()).toBe(0);
    expect(socket.closeCount).toBe(1);
    expect(socket.sent).toHaveLength(0);
    expect(onLastSocketDropped).toHaveBeenCalledTimes(1);
    expect(onLastSocketDropped).toHaveBeenCalledWith('p1');
  });

  it('detaches idle sockets after the heartbeat timeout window', () => {
    const { lifecycle, onLastSocketDropped } = makeLifecycle();
    const socket = makeMockSocket();

    lifecycle.attach(socket, 'p1');

    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS + HEARTBEAT_INTERVAL_MS + 1);

    expect(lifecycle.count()).toBe(0);
    expect(socket.closeCount).toBe(1);
    expect(onLastSocketDropped).toHaveBeenCalledWith('p1');
  });

  it('gives a behind connection the full timeout to drain, then reaps it', () => {
    // A long replay on a slow link takes more than one heartbeat to
    // arrive. Closing it mid-way would start the same replay again, so
    // it gets as long as a silent connection does. The limit is also
    // what keeps a link that never copes from reconnecting in a loop:
    // the client waits only 500 ms before it comes back.
    const { broadcaster, lifecycle, onLastSocketDropped } = makeLifecycle();
    const socket = makeMockSocket(MAX_BUFFERED_BYTES + 1);

    lifecycle.attach(socket, 'p1');
    // Saturate it the way production does: through a real broadcast.
    broadcaster.broadcast({
      kind: 'Event',
      matchId: 'match-lifecycle',
      ts: new Date().toISOString(),
      event: { sequence: 1 },
    } as IServerMessage);
    expect(broadcaster.isBehind(socket)).toBe(true);

    // The client's own heartbeats keep arriving: this is the
    // backpressure reap, not the idle reap.
    for (let waited = 0; waited < HEARTBEAT_TIMEOUT_MS; ) {
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
      lifecycle.noteInbound(socket);
      waited += HEARTBEAT_INTERVAL_MS;
    }
    expect(lifecycle.count()).toBe(1);

    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    expect(lifecycle.count()).toBe(0);
    expect(socket.closeCount).toBe(1);
    expect(onLastSocketDropped).toHaveBeenCalledWith('p1');
  });

  it('keeps a behind connection for as long as its queue shrinks', () => {
    // The client applies a replay only when it is complete. Closing a
    // slow link in the middle would start the same replay from zero.
    const { broadcaster, lifecycle } = makeLifecycle();
    const socket = Object.assign(makeMockSocket(), {
      bufferedAmount: MAX_BUFFERED_BYTES * 2,
    });
    lifecycle.attach(socket, 'p1');
    expect(broadcaster.admitForSend(socket)).toBe(false);

    const wait = (ticks: number, sentPerTick: number) => {
      for (let tick = 0; tick < ticks; tick += 1) {
        socket.bufferedAmount -= sentPerTick;
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        lifecycle.noteInbound(socket);
      }
    };
    const limit = HEARTBEAT_TIMEOUT_MS / HEARTBEAT_INTERVAL_MS;
    wait(limit * 3, 1000);
    expect(lifecycle.count()).toBe(1);
    // It stands still: from here on the limit counts.
    wait(limit + 1, 0);
    expect(lifecycle.count()).toBe(0);
  });

  it('keeps a behind connection while it answers the pings of its replay', () => {
    // `ws` lowers bufferedAmount only once everything waiting is written, so
    // a queue that drains slowly looks as if it stood still.
    const { broadcaster, lifecycle } = makeLifecycle();
    const pings: string[] = [];
    const socket = Object.assign(makeMockSocket(), {
      bufferedAmount: 0,
      // Those without a number only ask whether everything has arrived.
      ping: (data: string) => void (data !== '' && pings.push(data)),
    });
    lifecycle.attach(socket, 'p1');
    const chunks = 6;
    for (let chunk = 0; chunk < chunks; chunk += 1)
      broadcaster.safeSend(socket, {
        kind: 'ReplayChunk',
        matchId: 'match-lifecycle',
        ts: new Date().toISOString(),
        events: [],
      });
    expect(pings).toHaveLength(chunks);
    socket.bufferedAmount = MAX_BUFFERED_BYTES + 1;
    expect(broadcaster.admitForSend(socket)).toBe(false);

    const wait = (ticks: number) => {
      for (let tick = 0; tick < ticks; tick += 1) {
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        lifecycle.noteInbound(socket);
      }
    };
    const limit = HEARTBEAT_TIMEOUT_MS / HEARTBEAT_INTERVAL_MS;
    for (const ping of pings) {
      wait(limit);
      broadcaster.notePong(socket, ping);
    }
    expect(lifecycle.count()).toBe(1);
    // Answers it gave before, or to pings nobody sent, are no progress.
    for (const made of [pings[0], pings.at(-1)!, '1000', 'x']) {
      wait(1);
      broadcaster.notePong(socket, made);
    }
    expect(lifecycle.count()).toBe(0);
  });

  it('counts no fraction between two pings as an answer', () => {
    const { broadcaster, lifecycle } = makeLifecycle();
    const socket = Object.assign(makeMockSocket(), {
      bufferedAmount: 0,
      ping: () => undefined,
    });
    lifecycle.attach(socket, 'p1');
    broadcaster.safeSend(socket, {
      kind: 'ReplayChunk',
      matchId: 'match-lifecycle',
      ts: new Date().toISOString(),
      events: [],
    });
    socket.bufferedAmount = MAX_BUFFERED_BYTES + 1;
    expect(broadcaster.admitForSend(socket)).toBe(false);
    const limit = HEARTBEAT_TIMEOUT_MS / HEARTBEAT_INTERVAL_MS;
    for (let tick = 1; tick <= limit + 1; tick += 1) {
      broadcaster.notePong(socket, `${1 - 1 / (tick + 1)}`);
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
      lifecycle.noteInbound(socket);
    }
    expect(lifecycle.count()).toBe(0);
  });

  it('survives indefinitely on the client heartbeat cadence alone', () => {
    // The two halves of the contract, joined. The row above proves ONE
    // refresh keeps a socket alive; this drives the cadence the client
    // actually sends at against the reaper for several timeout windows.
    // It is what binds the two constants together - set the client
    // interval above the server timeout and this reds, while every
    // other row here stays green.
    const { lifecycle, onLastSocketDropped } = makeLifecycle();
    const socket = makeMockSocket();

    lifecycle.attach(socket, 'p1');

    // Four full timeout windows of a player who is watching, not acting.
    const ticks = Math.ceil((HEARTBEAT_TIMEOUT_MS * 4) / HEARTBEAT_INTERVAL_MS);
    for (let i = 0; i < ticks; i += 1) {
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
      lifecycle.noteInbound(socket);
    }

    expect(lifecycle.count()).toBe(1);
    expect(socket.closeCount).toBe(0);
    expect(onLastSocketDropped).not.toHaveBeenCalled();
  });
});
