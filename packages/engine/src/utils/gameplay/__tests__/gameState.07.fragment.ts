import {
  GameEventType,
  GamePhase,
  GameStatus,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameUnit,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameStartedPayload,
} from '@/types/gameplay';
/**
 * Game State Tests
 *
 * Tests for event-sourced game state derivation.
 */

import {
  deriveState,
  getUnitsAwaitingAction,
  allUnitsLocked,
} from '../gameState';
import { createStateWithUnits } from './gameState.test-helpers';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestUnit(overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id: 'unit-1',
    name: 'Test Mech',
    side: GameSide.Player,
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function createTestConfig(overrides: Partial<IGameConfig> = {}): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
    ...overrides,
  };
}

function createTestEvent(overrides: Partial<IGameEvent> = {}): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2024-01-01T00:00:00Z',
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {},
    ...overrides,
  } as IGameEvent;
}

// =============================================================================
// createInitialUnitState Tests
// =============================================================================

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

describe('getUnitsAwaitingAction', () => {
  it('should return units with pending lock state', () => {
    const state = createStateWithUnits([
      {
        id: 'u1',
        lockState: LockState.Pending,
        destroyed: false,
        pilotConscious: true,
      },
      {
        id: 'u2',
        lockState: LockState.Locked,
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

    const awaiting = getUnitsAwaitingAction(state);

    expect(awaiting).toHaveLength(1);
    expect(awaiting[0].id).toBe('u1');
  });
});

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
