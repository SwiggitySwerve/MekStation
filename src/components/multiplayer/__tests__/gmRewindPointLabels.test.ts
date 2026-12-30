import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { rewindPointTurns } from '../gmRewindPointLabels';

function battle() {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [],
    { id: 'match-points', createdAt: '2026-12-24T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  return advancePhase(session).events;
}

/** The point at the end of a one-event order. */
function pointAt(
  events: ReturnType<typeof battle>,
  index: number,
): IGmRewindPoint {
  const event = events[index];
  return {
    revision: event.sequence + 1,
    orderFirstRevision: event.sequence + 1,
    turn: event.turn,
    phase: event.phase,
  };
}

describe('rewind point labels', () => {
  it('names a point by its phase and the order that ends there', () => {
    const events = battle();
    const last = pointAt(events, events.length - 1);
    const [turn] = rewindPointTurns([last], events);
    expect(turn.label).toBe('Round 1');
    expect(turn.points[0].revision).toBe(last.revision);
    expect(turn.points[0].label).toMatch(/^Movement, after \S/);
  });

  it('keeps deployment separate from numbered rounds', () => {
    const first = { ...pointAt(battle(), 0), turn: 0 };
    expect(rewindPointTurns([first], [])[0].label).toBe('Deployment');
  });

  it('puts the newest point first', () => {
    const events = battle();
    const points = events.slice(2).map((_, at) => pointAt(events, at + 2));
    const listed = rewindPointTurns(points, events).flatMap((turn) =>
      turn.points.map(({ revision }) => revision),
    );
    expect(listed).toEqual([...listed].sort((a, b) => b - a));
    expect(listed).toHaveLength(points.length);
  });

  it('names an order the client does not hold by its phase alone', () => {
    const events = battle();
    const last = pointAt(events, events.length - 1);
    expect(rewindPointTurns([last], [])[0].points[0].label).toBe('Movement');
  });
});
