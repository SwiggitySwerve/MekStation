/**
 * deriveFoldedState may continue a state its caller already holds. It must do
 * so only when that state is proven to be the fold of a prefix of the log.
 */

import { describe, expect, it } from '@jest/globals';

import { GameSide, type IGameSession } from '@/types/gameplay';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { foldRevisionMatches, readFoldRevision } from '../foldRevision';
import { deriveFoldedState, deriveState } from '../gameStateReducer';

function startedSession(): IGameSession {
  const unit = (id: string, side: GameSide) => ({
    id,
    name: id,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  });
  return startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        unit('player-1', GameSide.Player),
        unit('opponent-1', GameSide.Opponent),
      ],
    ),
    GameSide.Player,
  );
}

function destroy(session: IGameSession, unitId: string): IGameSession {
  return appendEvent(
    session,
    createUnitDestroyedEvent(
      session.id,
      session.events.length,
      1,
      session.currentState.phase,
      unitId,
      'damage',
    ),
  );
}

describe('deriveFoldedState with a held session', () => {
  it('continues the held state and stamps only the new one', () => {
    const before = startedSession();
    const { events } = destroy(before, 'player-1');
    const rules = before.currentState.rangedRules;

    const continued = deriveFoldedState(before.id, events, rules, before);

    expect(continued).toEqual(deriveFoldedState(before.id, events, rules));
    // Untouched units are the held objects: the prefix was not folded again.
    expect(continued.units['opponent-1']).toBe(
      before.currentState.units['opponent-1'],
    );
    const held = readFoldRevision(before.currentState);
    const stamp = readFoldRevision(continued);
    expect(held && foldRevisionMatches(held, before.events)).toBe(true);
    expect(stamp && foldRevisionMatches(stamp, events)).toBe(true);
  });

  it('gives a separate state when nothing follows the held log', () => {
    const before = startedSession();
    const events = [...before.events];
    const continued = deriveFoldedState(
      before.id,
      events,
      before.currentState.rangedRules,
      before,
    );
    expect(continued).not.toBe(before.currentState);
    expect(continued).toEqual(before.currentState);
  });

  it.each([
    [
      'an unstamped state',
      (held: IGameSession) => ({
        events: held.events,
        currentState: { ...held.currentState, turn: 99 },
      }),
    ],
    [
      'a log that is not a prefix',
      (held: IGameSession) => destroy(held, 'opponent-1'),
    ],
    [
      'a prefix of equal copies',
      (held: IGameSession) => {
        const events = held.events.map((event) => ({ ...event }));
        return { events, currentState: deriveFoldedState(held.id, events) };
      },
    ],
  ])('folds the whole log again for %s', (_name, change) => {
    const before = startedSession();
    const { events } = destroy(before, 'player-1');
    const held = change(before);

    const state = deriveFoldedState(
      before.id,
      events,
      before.currentState.rangedRules,
      held,
    );

    expect(state).toEqual({
      ...deriveState(before.id, events),
      rangedRules: before.currentState.rangedRules,
    });
    expect(state.units['opponent-1']).not.toBe(
      held.currentState.units['opponent-1'],
    );
  });
});
