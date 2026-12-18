/**
 * Shared sequenced-turn fixture: an Atlas versus Marauder session in the
 * Player's movement, and a way to enter any phase from a chosen edge so a
 * test can pick the early or the ordinary melee window.
 */
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType, type IGameEvent } from '@/types/gameplay';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

export function sequencedMovement(id: string): IGameSession {
  const setup = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    {
      sequencedTurns: true,
      id,
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(
    startGame(setup, GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

/** Enter `phase` from `fromPhase`; for melee the edge decides early or ordinary. */
export function inPhase(
  id: string,
  phase: GamePhase,
  fromPhase: GamePhase = GamePhase.Movement,
): IGameSession {
  const session = sequencedMovement(id);
  const state = session.currentState;
  const entry = {
    id: 'physical-entry',
    gameId: session.id,
    sequence: 999,
    timestamp: '2026-05-19T00:00:00.000Z',
    type: GameEventType.PhaseChanged,
    turn: state.turn,
    phase,
    payload: { fromPhase, toPhase: phase },
  } as unknown as IGameEvent;
  return {
    ...session,
    currentState: {
      ...state,
      phase,
      turnEvents: [...state.turnEvents, entry],
    },
  };
}

/** The actor still owes a pass. No attack should be offered to this seat. */
export function evadingActivation(
  phase: GamePhase,
  from: GamePhase,
): IGameSession {
  const session = inPhase('evading-unit', phase, from);
  const state = session.currentState;
  const player = state.units['player-1'];
  return {
    ...session,
    currentState: {
      ...state,
      units: {
        ...state.units,
        'player-1': {
          ...player,
          position: { q: 0, r: 1 },
          isEvading: true,
          pilotSpas: ['street_fighter'],
        },
        'opponent-1': {
          ...state.units['opponent-1'],
          position: { q: 0, r: 2 },
        },
      },
    },
  };
}
