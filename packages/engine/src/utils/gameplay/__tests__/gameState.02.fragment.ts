import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  type IPhaseChangedPayload,
  type IInitiativeOrderSetPayload,
  type IInitiativeRolledPayload,
} from '@/types/gameplay';
/**
 * Game State Tests
 *
 * Tests for event-sourced game state derivation.
 */

import { createInitialGameState, applyEvent } from '../gameState';
import { createTestEvent, createOneUnitState } from './gameState.test-helpers';

describe('applyEvent - PhaseChanged', () => {
  it('should update phase and reset lock states', () => {
    const state = createOneUnitState();

    // Change phase
    const phaseEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.PhaseChanged,
      payload: {
        fromPhase: GamePhase.Initiative,
        toPhase: GamePhase.Movement,
      } as IPhaseChangedPayload,
    });

    const newState = applyEvent(state, phaseEvent);

    expect(newState.phase).toBe(GamePhase.Movement);
    expect(newState.activationIndex).toBe(0);
    expect(newState.units['unit-1'].lockState).toBe(LockState.Pending);
  });

  it('should reset movement tracking when entering movement phase', () => {
    let state = createOneUnitState();

    // Manually set movement values for testing
    state = {
      ...state,
      units: {
        ...state.units,
        'unit-1': {
          ...state.units['unit-1'],
          movementThisTurn: MovementType.Walk,
          hexesMovedThisTurn: 4,
          movedBackwardThisTurn: true,
          usedMechanicalJumpBoosterThisTurn: true,
        },
      },
    };

    // Change to movement phase
    const phaseEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.PhaseChanged,
      payload: {
        fromPhase: GamePhase.End,
        toPhase: GamePhase.Movement,
      } as IPhaseChangedPayload,
    });

    const newState = applyEvent(state, phaseEvent);

    expect(newState.units['unit-1'].movementThisTurn).toBe(
      MovementType.Stationary,
    );
    expect(newState.units['unit-1'].hexesMovedThisTurn).toBe(0);
    expect(newState.units['unit-1'].movedBackwardThisTurn).toBe(false);
    expect(newState.units['unit-1'].usedMechanicalJumpBoosterThisTurn).toBe(
      false,
    );
  });
});

// =============================================================================
// applyEvent Tests - TurnStarted
// =============================================================================

describe('applyEvent - TurnStarted', () => {
  it('should update turn number and reset events', () => {
    const initialState = createInitialGameState('game-1');

    const event = createTestEvent({
      type: GameEventType.TurnStarted,
      turn: 2,
      payload: {},
    });

    const newState = applyEvent(initialState, event);

    expect(newState.turn).toBe(2);
    expect(newState.phase).toBe(GamePhase.Initiative);
    expect(newState.activationIndex).toBe(0);
    expect(newState.turnEvents).toContain(event);
  });
});

// =============================================================================
// applyEvent Tests - InitiativeRolled
// =============================================================================

describe('applyEvent - InitiativeRolled', () => {
  it('should set initiative winner and first mover', () => {
    const initialState = createInitialGameState('game-1');

    const event = createTestEvent({
      type: GameEventType.InitiativeRolled,
      payload: {
        playerRoll: 8,
        opponentRoll: 5,
        winner: GameSide.Player,
        movesFirst: GameSide.Opponent,
      } as IInitiativeRolledPayload,
    });

    const newState = applyEvent(initialState, event);

    expect(newState.initiativeWinner).toBe(GameSide.Player);
    expect(newState.firstMover).toBe(GameSide.Opponent);
  });
});

describe('applyEvent - InitiativeOrderSet', () => {
  it('should set replayable initiative order and reset activation index', () => {
    const initialState = {
      ...createInitialGameState('game-1'),
      activationIndex: 3,
    };

    const event = createTestEvent({
      type: GameEventType.InitiativeOrderSet,
      payload: {
        winner: GameSide.Player,
        firstMover: GameSide.Opponent,
        secondMover: GameSide.Player,
      } as IInitiativeOrderSetPayload,
    });

    const newState = applyEvent(initialState, event);

    expect(newState.initiativeWinner).toBe(GameSide.Player);
    expect(newState.firstMover).toBe(GameSide.Opponent);
    expect(newState.activationIndex).toBe(0);
  });
});
