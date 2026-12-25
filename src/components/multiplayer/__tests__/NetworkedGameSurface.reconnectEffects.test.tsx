/**
 * A dropped connection takes the board off the page until the match is back.
 * The new board plays the hits missed meanwhile, and nothing already seen.
 */
import { act, render, screen } from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  GameEventType,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

const seat = (
  slotId: string,
  side: IMatchSeat['side'],
  playerId: string,
): IMatchSeat => ({
  slotId,
  side,
  seatNumber: 1,
  occupant: { playerId, displayName: playerId },
  kind: 'human',
  ready: true,
});
const SEATS = [
  seat('alpha-1', 'Alpha', 'host'),
  seat('bravo-1', 'Bravo', 'guest'),
];

function match(id: string, sequencedTurns: boolean) {
  const unit = (unitId: string, side: GameSide) => ({
    id: unitId,
    name: unitId,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-' + unitId,
    gunnery: 4,
    piloting: 5,
  });
  return startGame(
    createGameSession(
      {
        mapRadius: 4,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [unit('attacker', GameSide.Player), unit('target', GameSide.Opponent)],
      { sequencedTurns, id, createdAt: '2026-05-19T00:00:00.000Z' },
    ),
    GameSide.Player,
  );
}

describe.each([
  ['shared battle board', true],
  ['plain board', false],
])('reconnecting to a match on the %s', (_name, sequencedTurns) => {
  let played: string[];
  let unsubscribe: () => void;
  // One battle keeps its events while the connection comes and goes.
  let sessions: Record<string, ReturnType<typeof match>>;

  beforeEach(() => {
    sessions = {};
    jest.useFakeTimers();
    act(() => useAnimationQueue.getState().reset());
    played = [];
    unsubscribe = useAnimationQueue.subscribe((state, before) => {
      for (const { id } of state.active)
        if (!before.active.some((other) => other.id === id))
          played.push(id.split(':').at(-1)!);
    });
  });

  afterEach(() => {
    unsubscribe();
    act(() => useAnimationQueue.getState().reset());
    jest.useRealTimers();
  });

  function surface(shots: readonly string[], connected = true, id = 'match') {
    const session = (sessions[id] ??= match(id, sequencedTurns));
    const last = session.events.at(-1)!;
    const events = [
      ...session.events,
      ...shots.map(
        (shot, index) =>
          ({
            ...last,
            id: shot,
            sequence: last.sequence + 1 + index,
            timestamp: new Date(
              Date.parse(last.timestamp) + (1 + index) * 1000,
            ).toISOString(),
            type: GameEventType.AttackResolved,
            payload: {
              attackerId: 'attacker',
              targetId: 'target',
              weaponId: 'medium-laser',
              roll: 9,
              toHitNumber: 7,
              hit: true,
            },
          }) as unknown as IGameEvent,
      ),
    ];
    return (
      <NetworkedGameSurface
        mirrorSession={{ ...session, events }}
        mirrorEvents={events}
        seats={SEATS}
        playerId="guest"
        hostPlayerId="host"
        status={connected ? 'ready' : 'closed'}
        pausedInfo={null}
        closedInfo={connected ? null : {}}
        intentError={null}
        onClearIntentError={jest.fn()}
        onSendGameIntent={jest.fn(() => true)}
      />
    );
  }
  const settle = () => act(() => void jest.advanceTimersByTime(5000));

  it('plays the missed hits once, and none from before', () => {
    const { rerender } = render(surface(['old']));
    settle();
    expect(played).toEqual([]);
    rerender(surface(['old', 'seen']));
    settle();
    expect(played).toEqual(['seen']);

    rerender(surface(['old', 'seen'], false));
    expect(screen.queryByTestId('hex-grid')).toBeNull();
    // The missed events can land before the board is back.
    rerender(surface(['old', 'seen', 'missed-1', 'missed-2'], false));
    rerender(surface(['old', 'seen', 'missed-1', 'missed-2']));
    expect(screen.getByTestId('hex-grid')).toBeInTheDocument();
    settle();
    expect(played).toEqual(['seen', 'missed-1', 'missed-2']);
  });

  it('plays only the missed hits when the match comes back under other ids', () => {
    const { rerender } = render(surface(['old']));
    rerender(surface(['old', 'seen']));
    settle();
    rerender(surface(['old', 'seen'], false));
    // A match with hidden information that ended meanwhile: its full record.
    sessions.match = {
      ...sessions.match,
      events: sessions.match.events.map((event) => ({
        ...event,
        id: `recorded-${event.id}`,
      })),
    };
    rerender(surface(['recorded-old', 'recorded-seen', 'missed']));
    settle();
    expect(played).toEqual(['seen', 'missed']);
  });

  it('opens another match after a drop without its past', () => {
    const { rerender } = render(surface(['old']));
    rerender(surface(['old'], false));
    rerender(surface(['elsewhere'], true, 'other'));
    settle();
    expect(played).toEqual([]);
  });
});
