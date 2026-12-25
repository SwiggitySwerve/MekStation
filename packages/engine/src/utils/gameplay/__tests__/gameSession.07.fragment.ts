/**
 * Game Session Tests
 *
 * Comprehensive tests for the game session management module.
 * Tests all exported functions with full coverage of success and error cases.
 */

import {
  GamePhase,
  GameStatus,
  GameSide,
  type IGameConfig,
  type IGameUnit,
  type IGameSession,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  advancePhase,
  replayToSequence,
} from '../gameSession';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestConfig(overrides: Partial<IGameConfig> = {}): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
    ...overrides,
  };
}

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

function createTestUnits(): readonly IGameUnit[] {
  return [
    createTestUnit({ id: 'player-1', name: 'Atlas', side: GameSide.Player }),
    createTestUnit({
      id: 'player-2',
      name: 'Hunchback',
      side: GameSide.Player,
    }),
    createTestUnit({
      id: 'opponent-1',
      name: 'Marauder',
      side: GameSide.Opponent,
    }),
    createTestUnit({
      id: 'opponent-2',
      name: 'Warhammer',
      side: GameSide.Opponent,
    }),
  ];
}

function createActiveSession(): IGameSession {
  const config = createTestConfig();
  const units = createTestUnits();
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  return session;
}

// =============================================================================
// createGameSession Tests
// =============================================================================

describe('replayToSequence', () => {
  it('should return state at specific sequence', () => {
    let session = createActiveSession();
    session = advancePhase(session);
    session = advancePhase(session);

    // Replay to sequence 1 (game_started)
    const state = replayToSequence(session, 1);

    expect(state.status).toBe(GameStatus.Active);
    expect(state.phase).toBe(GamePhase.Initiative);
  });

  it('should return initial state for sequence 0', () => {
    const session = createActiveSession();

    const state = replayToSequence(session, 0);

    expect(state.status).toBe(GameStatus.Setup);
  });

  it('should include events up to and including sequence', () => {
    let session = createActiveSession();
    const startedSequence = session.events[1].sequence;
    session = advancePhase(session);

    const state = replayToSequence(session, startedSequence);

    expect(state.status).toBe(GameStatus.Active);
    expect(state.phase).toBe(GamePhase.Initiative);
  });

  it('should handle sequence beyond all events', () => {
    const session = createActiveSession();

    const state = replayToSequence(session, 9999);

    // Should include all events
    expect(state.status).toBe(session.currentState.status);
  });
});
