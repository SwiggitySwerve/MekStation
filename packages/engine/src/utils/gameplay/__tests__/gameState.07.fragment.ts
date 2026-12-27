import {
  GameEventType,
  GameStatus,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameCreatedPayload,
  type IGameStartedPayload,
} from '@/types/gameplay';
/**
 * Game State Tests
 *
 * Tests for event-sourced game state derivation.
 */

import { deriveState, allUnitsLocked } from '../gameState';
import { createTestConfig, createTestUnit } from './game.test-helpers';
import {
  createStateWithUnits,
  createTestEvent,
} from './gameState.test-helpers';

describe('deriveState', () => {
  it('should apply all events in sequence', () => {
    const events: IGameEvent[] = [
      createTestEvent({
        id: 'e1',
        sequence: 1,
        type: GameEventType.GameCreated,
        payload: {
          config: createTestConfig(),
          units: [createTestUnit()],
        } as IGameCreatedPayload,
      }),
      createTestEvent({
        id: 'e2',
        sequence: 2,
        type: GameEventType.GameStarted,
        payload: { firstSide: GameSide.Player } as IGameStartedPayload,
      }),
    ];

    const state = deriveState('game-1', events);

    expect(state.status).toBe(GameStatus.Active);
    expect(state.turn).toBe(1);
    expect(Object.keys(state.units)).toHaveLength(1);
  });

  it('should return initial state for empty events', () => {
    const state = deriveState('game-1', []);

    expect(state.gameId).toBe('game-1');
    expect(state.status).toBe(GameStatus.Setup);
    expect(state.units).toEqual({});
  });
});

// =============================================================================
// State Query Functions
// =============================================================================

describe('allUnitsLocked', () => {
  it('should return true when all active units are locked', () => {
    const state = createStateWithUnits([
      {
        id: 'u1',
        lockState: LockState.Locked,
        destroyed: false,
        pilotConscious: true,
      },
      {
        id: 'u2',
        lockState: LockState.Resolved,
        destroyed: false,
        pilotConscious: true,
      },
      {
        id: 'u2b',
        lockState: LockState.Revealed,
        destroyed: false,
        pilotConscious: true,
      },
      {
        id: 'u3',
        lockState: LockState.Pending,
        destroyed: true,
        pilotConscious: true,
      },
    ]);

    expect(allUnitsLocked(state)).toBe(true);
  });

  it('should return false when any active unit is not locked', () => {
    const state = createStateWithUnits([
      {
        id: 'u1',
        lockState: LockState.Locked,
        destroyed: false,
        pilotConscious: true,
      },
      {
        id: 'u2',
        lockState: LockState.Pending,
        destroyed: false,
        pilotConscious: true,
      },
    ]);

    expect(allUnitsLocked(state)).toBe(false);
  });
});
