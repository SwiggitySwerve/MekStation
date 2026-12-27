/**
 * Game Session Tests
 *
 * Comprehensive tests for the game session management module.
 * Tests all exported functions with full coverage of success and error cases.
 */

import {
  GamePhase,
  GameSide,
  LockState,
  type IGameSession,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  endGame,
  advancePhase,
  canAdvancePhase,
  rollInitiative,
  lockMovement,
} from '../gameSession';
import { createTestConfig, createTestUnits } from './game.test-helpers';

// =============================================================================
// Test Fixtures
// =============================================================================

function createActiveSession(): IGameSession {
  const config = createTestConfig();
  const units = createTestUnits();
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  return session;
}

function createMovementPhaseSession(): IGameSession {
  let session = createActiveSession();
  // Roll initiative first
  session = rollInitiative(session);
  // Advance to movement phase
  session = advancePhase(session);
  return session;
}

// =============================================================================
// advancePhase Tests
// =============================================================================

describe('advancePhase', () => {
  it('should advance from Initiative to Movement', () => {
    const session = createActiveSession();

    const advanced = advancePhase(session);

    expect(advanced.currentState.phase).toBe(GamePhase.Movement);
  });

  it('should add phase_changed event', () => {
    const session = createActiveSession();
    const eventCount = session.events.length;

    const advanced = advancePhase(session);

    expect(advanced.events).toHaveLength(eventCount + 1);
    expect(advanced.events[advanced.events.length - 1].type).toBe(
      'phase_changed',
    );
  });

  it('should wrap from End to Initiative phase', () => {
    let session = createActiveSession();
    // Advance through all phases
    session = advancePhase(session); // -> Movement
    session = advancePhase(session); // -> WeaponAttack
    session = advancePhase(session); // -> PhysicalAttack
    session = advancePhase(session); // -> Heat
    session = advancePhase(session); // -> End

    session = advancePhase(session); // -> Initiative (wrap)

    expect(session.currentState.phase).toBe(GamePhase.Initiative);
  });

  it('should not increment turn when not wrapping', () => {
    const session = createActiveSession();
    const initialTurn = session.currentState.turn;

    const advanced = advancePhase(session);

    expect(advanced.currentState.turn).toBe(initialTurn);
  });

  it('should reset lock states on phase change', () => {
    let session = createMovementPhaseSession();
    // Lock a unit
    session = lockMovement(session, 'player-1');
    expect(session.currentState.units['player-1'].lockState).toBe(
      LockState.Locked,
    );

    // Lock all other units so we can advance
    session = lockMovement(session, 'player-2');
    session = lockMovement(session, 'opponent-1');
    session = lockMovement(session, 'opponent-2');

    session = advancePhase(session);

    expect(session.currentState.units['player-1'].lockState).toBe(
      LockState.Pending,
    );
  });
});

// =============================================================================
// canAdvancePhase Tests
// =============================================================================

describe('canAdvancePhase', () => {
  it('should return false if game is not active', () => {
    const config = createTestConfig();
    const units = createTestUnits();
    const session = createGameSession(config, units);

    expect(canAdvancePhase(session)).toBe(false);
  });

  it('should return false if game is completed', () => {
    let session = createActiveSession();
    session = endGame(session, GameSide.Player, 'destruction');

    expect(canAdvancePhase(session)).toBe(false);
  });

  it('should return true for Initiative phase (no lock requirement)', () => {
    const session = createActiveSession();
    expect(session.currentState.phase).toBe(GamePhase.Initiative);

    expect(canAdvancePhase(session)).toBe(true);
  });

  it('should return false for Movement phase with unlocked units', () => {
    const session = createMovementPhaseSession();

    expect(canAdvancePhase(session)).toBe(false);
  });

  it('should return true for Movement phase with all units locked', () => {
    let session = createMovementPhaseSession();
    session = lockMovement(session, 'player-1');
    session = lockMovement(session, 'player-2');
    session = lockMovement(session, 'opponent-1');
    session = lockMovement(session, 'opponent-2');

    expect(canAdvancePhase(session)).toBe(true);
  });

  it('should return true for Heat phase (no lock requirement)', () => {
    let session = createActiveSession();
    session = advancePhase(session); // -> Movement
    session = advancePhase(session); // -> WeaponAttack
    session = advancePhase(session); // -> PhysicalAttack
    session = advancePhase(session); // -> Heat

    expect(canAdvancePhase(session)).toBe(true);
  });

  it('should return true for End phase (no lock requirement)', () => {
    let session = createActiveSession();
    // Advance to End phase
    session = advancePhase(session); // -> Movement
    session = advancePhase(session); // -> WeaponAttack
    session = advancePhase(session); // -> PhysicalAttack
    session = advancePhase(session); // -> Heat
    session = advancePhase(session); // -> End
    expect(session.currentState.phase).toBe(GamePhase.End);

    expect(canAdvancePhase(session)).toBe(true);
  });
});
