/**
 * What a match screen is told about its connection: `status` together with
 * the pause, the close, the error and the reconnect offer that belong to it.
 * Driven through the real client over an in-memory socket.
 */

import { act, renderHook } from '@testing-library/react';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { useGameplayStore } from '@/stores/useGameplayStore';

import { auth, MockSocket } from './multiplayerSession.test-helpers';

const base = { matchId: 'match-1', ts: '2026-04-30T00:00:00.000Z' };
const START = {
  ...base,
  kind: 'ReplayStart',
  fromSeq: 0,
  totalEvents: 0,
} as IServerMessage;
const END = { ...base, kind: 'ReplayEnd', toSeq: 0 } as IServerMessage;
const RESUMED: IServerMessage = { ...base, kind: 'MatchResumed' };
const PAUSED: IServerMessage = {
  ...base,
  kind: 'MatchPaused',
  reason: 'peer-pending',
  pendingSlots: ['bravo-1'],
  graceRemainingMs: 30_000,
  pendingExpiresAtMs: 40_000,
};
const CLOSED: IServerMessage = {
  ...base,
  kind: 'Close',
  reason: 'Match closed',
};
const RELOAD: IServerMessage = {
  ...base,
  kind: 'Error',
  code: 'PROTOCOL_VIOLATION',
  reason: 'reload-required: Reload this tab to open this match.',
};
const PAUSE = {
  reason: 'peer-pending',
  pendingSlots: ['bravo-1'],
  graceRemainingMs: 30_000,
  pendingExpiresAtMs: 40_000,
};
const PAUSE_ERROR = {
  code: 'MATCH_PAUSED',
  reason: 'Waiting for a player to come back.',
};
const QUIET = {
  error: null,
  pausedInfo: null,
  closedInfo: null,
  offers: false,
};

function mount(reconnect = false, matchId: string | null = 'match-1') {
  const sockets: MockSocket[] = [];
  const view = renderHook(
    (props: { matchId: string | null }) =>
      useMultiplayerSession('ws://example.test/socket', props.matchId, auth, {
        reconnect,
        socketFactory: () => {
          const socket = new MockSocket();
          sockets.push(socket);
          return socket;
        },
      }),
    { initialProps: { matchId } },
  );
  const socket = () => sockets[sockets.length - 1];
  return {
    ...view,
    socket,
    open: () => act(() => socket().onopen?.({})),
    receive: (...frames: IServerMessage[]) =>
      act(() => frames.forEach((frame) => socket().emit(frame))),
    drop: () => act(() => socket().onclose?.({})),
    /** Waits just until the client tries again: a new socket has a deadline. */
    retry: () => {
      const before = sockets.length;
      for (let step = 0; step < 300 && sockets.length === before; step += 1)
        act(() => jest.advanceTimersByTime(200));
      expect(sockets).toHaveLength(before + 1);
    },
    /** One order whose write fails, as on a socket that is going away. */
    failToSend: () =>
      act(() => {
        const send = jest.spyOn(socket(), 'send').mockImplementation(() => {
          throw new Error('socket is gone');
        });
        view.result.current.sendIntent({ kind: 'LeaveSeat', slotId: 'a-1' });
        send.mockRestore();
      }),
    connection: () => {
      const { status, error, pausedInfo, closedInfo, reconnectNow } =
        view.result.current;
      return {
        status,
        error,
        pausedInfo,
        closedInfo,
        offers: reconnectNow !== null,
      };
    },
  };
}

describe('useMultiplayerSession connection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useGameplayStore.getState().reset();
  });
  afterEach(() => {
    jest.useRealTimers();
    useGameplayStore.getState().reset();
  });

  it('is idle without a match, then connecting, then ready', () => {
    const page = mount(false, null);
    expect(page.connection()).toEqual({ ...QUIET, status: 'idle' });
    page.rerender({ matchId: 'match-1' });
    expect(page.connection()).toEqual({ ...QUIET, status: 'connecting' });
    page.open();
    page.receive(START, END);
    expect(page.connection()).toEqual({ ...QUIET, status: 'ready' });
  });

  it('shows a repeated pause once and leaves it on one resume', () => {
    const page = mount();
    page.open();
    page.receive(START, END, PAUSED, PAUSED);
    expect(page.connection()).toEqual({
      ...QUIET,
      status: 'paused',
      error: PAUSE_ERROR,
      pausedInfo: PAUSE,
    });
    page.receive(RESUMED);
    expect(page.connection()).toEqual({ ...QUIET, status: 'ready' });
    page.receive(RESUMED);
    expect(page.connection()).toEqual({ ...QUIET, status: 'ready' });
  });

  it('drops the pause with a lost line and offers a button until ready', () => {
    const page = mount(true);
    page.open();
    page.receive(START, END, PAUSED);
    page.drop();
    expect(page.connection()).toEqual({ ...QUIET, status: 'connecting' });
    for (let tries = 0; tries < 2; tries += 1) {
      page.retry();
      page.drop();
    }
    expect(page.connection()).toEqual({
      ...QUIET,
      status: 'connecting',
      offers: true,
    });
    page.retry();
    page.open();
    page.receive(PAUSED);
    expect(page.connection()).toMatchObject({ status: 'paused', offers: true });
    page.receive(RESUMED);
    expect(page.connection()).toEqual({
      ...QUIET,
      status: 'ready',
      offers: true,
    });
    page.receive(START, END);
    expect(page.connection()).toEqual({ ...QUIET, status: 'ready' });
    page.unmount();
  });

  it('stays closed when frames arrive after the server closed the match', () => {
    const page = mount(true);
    page.open();
    page.receive(START, END, PAUSED, CLOSED);
    const closed = {
      ...QUIET,
      status: 'closed',
      closedInfo: { code: undefined, reason: 'Match closed' },
    };
    expect(page.connection()).toEqual(closed);
    page.receive(PAUSED, RESUMED, START, END, CLOSED);
    page.drop();
    act(() => jest.advanceTimersByTime(60_000));
    expect(page.connection()).toEqual(closed);
    page.rerender({ matchId: 'match-2' });
    expect(page.connection()).toEqual({ ...QUIET, status: 'connecting' });
  });

  it('asks for a reload whatever arrives afterwards', () => {
    const page = mount(true);
    page.open();
    page.receive(START, END, RELOAD);
    expect(page.connection()).toMatchObject({
      status: 'reload-required',
      error: { code: 'reload-required' },
    });
    page.receive(PAUSED, RESUMED, START, END, CLOSED);
    page.drop();
    act(() => jest.advanceTimersByTime(60_000));
    expect(page.connection()).toMatchObject({ status: 'reload-required' });
  });

  it('keeps the pause under a failed send, and recovers from both', () => {
    const page = mount(true);
    page.open();
    page.receive(START, END, PAUSED);
    page.failToSend();
    expect(page.connection()).toEqual({
      ...QUIET,
      status: 'error',
      error: { code: 'CLIENT_ERROR', reason: 'socket is gone' },
      pausedInfo: PAUSE,
    });
    page.receive(START, END);
    expect(page.connection()).toEqual({ ...QUIET, status: 'ready' });
  });

  // An order sent between the server's Close and the end of the socket.
  it('shows a failed send over a closed match, which stays known', () => {
    const page = mount();
    page.open();
    page.receive(START, END, CLOSED);
    page.failToSend();
    expect(page.connection()).toEqual({
      ...QUIET,
      status: 'error',
      error: { code: 'CLIENT_ERROR', reason: 'socket is gone' },
      closedInfo: { code: undefined, reason: 'Match closed' },
    });
  });

  it('ignores pause and ready of a match given up here, but not the offer', () => {
    const page = mount(true);
    page.open();
    for (let tries = 0; tries < 3; tries += 1) {
      page.drop();
      page.retry();
    }
    expect(page.connection()).toMatchObject({ offers: true });
    act(() => useGameplayStore.getState().setLocalMatchStatus('aborted'));
    page.open();
    page.receive(PAUSED, RESUMED);
    expect(page.connection()).toEqual({
      ...QUIET,
      status: 'connecting',
      offers: true,
    });
    page.receive(START, END);
    expect(page.connection()).toEqual({ ...QUIET, status: 'connecting' });
    page.unmount();
  });
});
