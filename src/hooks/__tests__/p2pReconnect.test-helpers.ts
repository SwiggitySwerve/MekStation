/**
 * Event, session, channel and metadata fixtures shared by the P2P reconnect
 * suites.
 */

import type { IGameSessionChannel } from '@/lib/p2p';
import type { IGameSession } from '@/types/gameplay';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';

export function makeEvent(
  sequence: number,
  id = `event-${sequence}`,
): IGameEvent {
  return {
    id,
    gameId: 'match-1',
    sequence,
    timestamp: '2026-04-30T00:00:00.000Z',
    type: GameEventType.GameStarted,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: {
      firstSide: GameSide.Player,
    },
  };
}

export function makeHydratedSession(): IGameSession {
  return {
    id: 'match-1',
    createdAt: '2026-04-30T00:00:00.000Z',
    updatedAt: '2026-04-30T00:00:00.000Z',
    config: {
      mapRadius: 4,
      turnLimit: 5,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units: [],
    events: [],
    currentState: {} as IGameSession['currentState'],
  };
}

export function makeChannel(matchId = 'match-1') {
  let replayCallback: Parameters<
    IGameSessionChannel['onReplayStream']
  >[0] = () => undefined;

  const channel = {
    broadcastEvent: jest.fn(),
    onPeerEvent: jest.fn(() => jest.fn()),
    broadcastIntent: jest.fn(),
    onPeerIntent: jest.fn(() => jest.fn()),
    broadcastRejection: jest.fn(),
    onPeerRejection: jest.fn(() => jest.fn()),
    broadcastReconnectRequest: jest.fn(),
    onReconnectRequest: jest.fn(() => jest.fn()),
    broadcastReplayStream: jest.fn(),
    onReplayStream: jest.fn((callback) => {
      replayCallback = callback;
      return jest.fn();
    }),
    broadcastReconnectReject: jest.fn(),
    onReconnectReject: jest.fn(() => jest.fn()),
  } as IGameSessionChannel;

  return {
    channel,
    emitReplay: (events: readonly IGameEvent[], done = true) => {
      replayCallback({
        kind: 'replay-stream',
        matchId,
        events,
        done,
      });
    },
  };
}

export const metadata = {
  matchId: 'match-1',
  hostPeerId: 'host-peer',
  guestPeerId: 'guest-peer',
  status: 'active' as const,
  lastActivity: '2026-04-30T00:00:00.000Z',
};
