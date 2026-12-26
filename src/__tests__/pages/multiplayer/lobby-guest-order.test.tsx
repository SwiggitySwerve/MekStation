/** A renewed home sign-in must ask about a lost order, never issue it again. */
import { act, render, screen } from '@testing-library/react';

import type { IUseMultiplayerSessionResult } from '@/hooks/useMultiplayerSession';
import type { IClientWebSocket } from '@/lib/multiplayer/client';
import type {
  IClientMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  hostedMovementSession,
  SEATS,
} from '@/components/multiplayer/__tests__/hostedMovement.test-helpers';
import { HomeDoorGuest } from '@/pages-modules/multiplayer/HomeDoorGuest';
import {
  readMultiplayerToken,
  storeLaunchedMatch,
  storeMultiplayerToken,
} from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import LobbyPage from '@/pages/multiplayer/lobby/[roomCode]';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import { RECONNECT_INITIAL_MS } from '@/types/multiplayer/Protocol';

jest.mock('next/router', () => ({
  useRouter: () => ({
    pathname: '/multiplayer/lobby/[roomCode]',
    isReady: true,
    query: { roomCode: 'ROOM01' },
  }),
}));

let mockSession: IUseMultiplayerSessionResult;
const mockSockets: GuestSocket[] = [];
jest.mock('@/hooks/useMultiplayerSession', () => {
  const actual = jest.requireActual<
    typeof import('@/hooks/useMultiplayerSession')
  >('@/hooks/useMultiplayerSession');
  return {
    ...actual,
    useMultiplayerSession: (
      ...[url, id, auth]: Parameters<typeof actual.useMultiplayerSession>
    ) => {
      mockSession = actual.useMultiplayerSession(url, id, auth, {
        socketFactory: () => {
          const socket = new GuestSocket();
          mockSockets.push(socket);
          return socket;
        },
      });
      return mockSession;
    },
  };
});

const matchId = 'match-1';
const playerId = 'pid_3yJ8Qw1aBcDeFgHiJkLmNoPqRsTuVwXyZ';
const envelope = { matchId, ts: '2026-05-19T00:00:00.000Z' };
const HOUR = 3_600_000;

function signIn(now = Date.now()) {
  const token = {
    playerId,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 6 * HOUR).toISOString(),
    publicKey: 'cHVibGljLWtleQ==',
    signature: 'c2lnbmF0dXJl',
  };
  return { token, wireToken: encodeTokenForWire(token), displayName: 'Hana' };
}

class GuestSocket implements IClientWebSocket {
  readyState = 1;
  sent: IClientMessage[] = [];
  onopen: IClientWebSocket['onopen'] = null;
  onclose: IClientWebSocket['onclose'] = null;
  onerror: IClientWebSocket['onerror'] = null;
  onmessage: IClientWebSocket['onmessage'] = null;

  send(data: string) {
    this.sent.push(JSON.parse(data) as IClientMessage);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  emit(frame: IServerMessage) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  replay(events: readonly unknown[]) {
    this.onopen?.({});
    this.emit({
      ...envelope,
      kind: 'LobbyUpdated',
      status: 'active',
      hostPlayerId: 'pid_host',
      seats: SEATS.map((seat) =>
        seat.side === 'Bravo'
          ? { ...seat, occupant: { playerId, displayName: 'Hana' } }
          : seat,
      ),
    });
    this.emit({
      ...envelope,
      kind: 'ReplayStart',
      streamGeneration: 'a'.repeat(32),
      fromDeliverySequence: 0,
      totalEvents: events.length,
    });
    this.emit({
      ...envelope,
      kind: 'ReplayChunk',
      deliverySequences: events.map((_, i) => i),
      events: [...events],
    });
    expect(this.sent.some((frame) => frame.kind === 'OrderInquiry')).toBe(
      false,
    );
    this.emit({
      ...envelope,
      kind: 'ReplayEnd',
      toDeliverySequence: events.length - 1,
    });
  }
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  mockSockets.length = 0;
  sessionStorage.clear();
  document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
});

it('keeps a cold home sign-in on its battle when a new lobby reuses its code', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  const { wireToken: token, displayName } = signIn();
  jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
    const data =
      url === '/api/door/identity'
        ? { matchId, roomCode: 'ROOM01', playerId, displayName, token }
        : { matchId: 'waiting', status: 'lobby', layout: '1v1' };
    return { ok: true, status: 200, json: async () => data } as Response;
  });
  await act(async () => {
    render(
      <HomeDoorGuest>
        <LobbyPage />
      </HomeDoorGuest>,
    );
  });
  await act(async () => mockSockets[0].onopen?.({}));
  expect(mockSockets[0].sent).toContainEqual(
    expect.objectContaining({ kind: 'SessionJoin', matchId }),
  );
  expect(readMultiplayerToken('ROOM01')?.matchId).toBe(matchId);
});

it('joins the confirmed game even if this tab saw another game launch with its code', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  storeLaunchedMatch('ROOM01', 'previous-game');
  storeMultiplayerToken('ROOM01', signIn(), matchId);
  jest
    .spyOn(global, 'fetch')
    .mockResolvedValue({ ok: false, status: 404 } as Response);
  await act(async () => {
    render(<LobbyPage />);
  });
  await act(async () => mockSockets[0].onopen?.({}));
  expect(mockSockets[0].sent).toContainEqual(
    expect.objectContaining({ kind: 'SessionJoin', matchId }),
  );
});

it.each([6, 7 * 24])(
  'checks the same guest’s unanswered Pass on renewal after %i hours',
  async (hours) => {
    jest.useFakeTimers();
    document.cookie = 'mekstation_door=1; Path=/';
    storeMultiplayerToken('ROOM01', signIn(), matchId);
    const wake = Date.now() + hours * HOUR;
    const renewed = signIn(wake);
    jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      if (url === '/api/door/identity') {
        if (Date.now() < wake) throw new Error('Host offline');
        const { wireToken: token, displayName } = renewed;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            token,
            displayName,
            matchId,
            roomCode: matchId,
          }),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });
    await act(async () => {
      render(<LobbyPage />);
    });
    const { events } = hostedMovementSession(true, matchId);
    const [first] = mockSockets;
    await act(async () => first.replay(events));
    expect(mockSession.clientLifecycle?.ready).toBe(true);
    act(() => mockSession.sendIntent({ kind: 'Pass', unitId: 'opponent-1' }));
    const order = first.sent.find((frame) => frame.kind === 'Intent');
    if (!order?.intentId) throw new Error('Pass had no order id');
    const { intentId } = order;
    expect(order.intent.kind).toBe('Pass');

    // Lose the reply, then let the first reconnect discover the expired token.
    await act(async () => first.close());
    expect(mockSession.clientLifecycle?.pendingIntentCount).toBe(1);
    jest.setSystemTime(wake);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(RECONNECT_INITIAL_MS);
    });
    await act(async () => mockSockets[1].close());
    expect(readMultiplayerToken('ROOM01')?.state.wireToken).toBe(
      renewed.wireToken,
    );
    const back = mockSockets[2];
    await act(async () => back.replay(events));
    expect(mockSession.clientLifecycle?.ready).toBe(true);
    expect(mockSession.lobbyState?.status).toBe('active');
    expect(mockSession.intentError).toBeNull();
    expect(back.sent.filter((frame) => frame.kind === 'Intent')).toEqual([]);
    expect(back.sent.filter((frame) => frame.kind === 'OrderInquiry')).toEqual([
      { kind: 'OrderInquiry', matchId, intentId, ts: expect.any(String) },
    ]);
    act(() =>
      back.emit({
        ...envelope,
        kind: 'OrderStatus',
        intentId,
        result: 'missed',
      }),
    );
    const notice = screen.getByTestId('intent-notice-toast');
    expect(notice).toBeVisible();
    expect(notice).toHaveTextContent('Pass failed. Retry if still needed.');
    expect(
      mockSockets
        .flatMap((socket) => socket.sent)
        .filter((frame) => frame.kind === 'Intent'),
    ).toEqual([order]);
  },
);
