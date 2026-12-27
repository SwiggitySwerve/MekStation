import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  type IGameSession,
  type IMovementEnhancementActivatedPayload,
} from '@/types/gameplay';

import {
  activateMovementEnhancement,
  createGameSession,
  rollInitiative,
  startGame,
} from '../gameSession';
import { makeConfig, makeUnits } from './gameSessionMovementUnits.test-helpers';

function makeMovementSession(): IGameSession {
  let session = createGameSession(
    makeConfig(),
    makeUnits({ hasMASC: true, hasSupercharger: true }),
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  return {
    ...session,
    currentState: {
      ...session.currentState,
      status: GameStatus.Active,
      phase: GamePhase.Movement,
      units: {
        ...session.currentState.units,
        'player-1': {
          ...session.currentState.units['player-1'],
          lockState: LockState.Pending,
        },
      },
    },
  };
}

describe('activateMovementEnhancement', () => {
  it('emits a replayable MASC activation event without consuming movement', () => {
    const session = makeMovementSession();

    const next = activateMovementEnhancement(session, 'player-1', 'MASC');

    const event = next.events.find(
      (entry) => entry.type === GameEventType.MovementEnhancementActivated,
    );
    expect(event?.payload as IMovementEnhancementActivatedPayload).toEqual({
      unitId: 'player-1',
      enhancement: 'MASC',
    });
    expect(next.currentState.units['player-1'].activeMASC).toBe(true);
    expect(next.currentState.units['player-1'].lockState).toBe(
      LockState.Pending,
    );
    expect(next.currentState.activationIndex).toBe(
      session.currentState.activationIndex,
    );
  });

  it('emits a replayable Supercharger activation event', () => {
    const session = makeMovementSession();

    const next = activateMovementEnhancement(
      session,
      'player-1',
      'Supercharger',
    );

    expect(next.currentState.units['player-1'].activeSupercharger).toBe(true);
    expect(next.events.at(-1)?.payload).toMatchObject({
      unitId: 'player-1',
      enhancement: 'Supercharger',
    });
  });

  it('does not activate missing or already-active boosters', () => {
    const session = makeMovementSession();
    const withoutMasc = withUnitState(session, 'player-1', {
      ...session.currentState.units['player-1'],
      hasMASC: false,
    });

    expect(activateMovementEnhancement(withoutMasc, 'player-1', 'MASC')).toBe(
      withoutMasc,
    );

    const activated = activateMovementEnhancement(session, 'player-1', 'MASC');
    expect(activateMovementEnhancement(activated, 'player-1', 'MASC')).toBe(
      activated,
    );
  });
});
