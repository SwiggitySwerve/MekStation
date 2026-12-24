/**
 * The morale pass reads the state before every trigger. One running fold
 * must supply all of them: a fold per trigger made long battles quadratic.
 */

import type * as gameState from '@/utils/gameplay/gameState';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { deriveAllMoraleShifts } from '../moraleEvaluation';

let mockApplied = 0;
jest.mock('@/utils/gameplay/gameState', () => {
  const actual = jest.requireActual<typeof gameState>(
    '@/utils/gameplay/gameState',
  );
  return {
    ...actual,
    applyEvent: (...args: Parameters<typeof actual.applyEvent>) => {
      mockApplied += 1;
      return actual.applyEvent(...args);
    },
  };
});

function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

function createComponentDestroyedEvent(): IGameEvent {
  const base = createUnitDestroyedEvent(
    'game',
    1,
    1,
    GamePhase.WeaponAttack,
    'player-0',
    'damage',
  );
  return {
    ...base,
    type: GameEventType.ComponentDestroyed,
    payload: {
      unitId: 'player-0',
      location: 'left_arm',
      componentType: 'actuator',
      slotIndex: 0,
    },
  };
}

describe('deriveAllMoraleShifts fold cost', () => {
  it('folds each event at most once however many triggers the log holds', () => {
    const units = Array.from({ length: 12 }, (_, index) =>
      gameUnit(
        `${index % 2 ? 'opponent' : 'player'}-${index}`,
        index % 2 ? GameSide.Opponent : GameSide.Player,
      ),
    );
    let session = startGame(
      createGameSession(
        {
          mapRadius: 8,
          turnLimit: 0,
          victoryConditions: ['elimination'],
          optionalRules: [],
        },
        units,
      ),
      GameSide.Player,
    );
    for (const unit of units.slice(0, 8)) {
      session = appendEvent(
        session,
        createUnitDestroyedEvent(
          session.id,
          session.events.length,
          1,
          session.currentState.phase,
          unit.id,
          'damage',
        ),
      );
    }

    mockApplied = 0;
    const shifts = deriveAllMoraleShifts(session.events);

    expect(shifts.length).toBeGreaterThan(1);
    expect(mockApplied).toBeGreaterThan(0);
    expect(mockApplied).toBeLessThan(session.events.length);
  });

  it('folds nothing when no event can shift morale', () => {
    const event = createComponentDestroyedEvent();
    mockApplied = 0;
    expect(deriveAllMoraleShifts([event])).toEqual([]);
    expect(mockApplied).toBe(0);
  });
});
