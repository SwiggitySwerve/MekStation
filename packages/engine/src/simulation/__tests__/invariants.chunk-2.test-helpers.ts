/**
 * Tests for invariant checkers
 */

import { type IGameState, GamePhase, GameStatus } from '@/types/gameplay';

import { checkPhaseTransitions } from '../invariants/checkers';

function createMinimalGameState(overrides?: Partial<IGameState>): IGameState {
  return {
    gameId: 'test-game',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {},
    turnEvents: [],
    ...overrides,
  };
}

describe('Invariant Checkers', () => {
  describe('checkPhaseTransitions', () => {
    it('should return empty array for valid phase transition', () => {
      const currentState = createMinimalGameState({
        phase: GamePhase.Movement,
      });
      const previousState = createMinimalGameState({
        phase: GamePhase.Initiative,
      });

      const violations = checkPhaseTransitions(currentState, previousState);
      expect(violations).toEqual([]);
    });

    it('should detect invalid phase transition', () => {
      const currentState = createMinimalGameState({
        phase: GamePhase.Initiative,
      });
      const previousState = createMinimalGameState({
        phase: GamePhase.Movement,
      });

      const violations = checkPhaseTransitions(currentState, previousState);
      expect(violations).toHaveLength(1);
      expect(violations[0].invariant).toBe('phase_transitions');
      expect(violations[0].severity).toBe('critical');
      expect(violations[0].message).toContain('Invalid phase transition');
      expect(violations[0].context.fromPhase).toBe(GamePhase.Movement);
      expect(violations[0].context.toPhase).toBe(GamePhase.Initiative);
    });

    it('should allow same phase (no transition)', () => {
      const currentState = createMinimalGameState({
        phase: GamePhase.Movement,
      });
      const previousState = createMinimalGameState({
        phase: GamePhase.Movement,
      });

      const violations = checkPhaseTransitions(currentState, previousState);
      expect(violations).toEqual([]);
    });

    it('should handle undefined previous state', () => {
      const currentState = createMinimalGameState({
        phase: GamePhase.Initiative,
      });

      const violations = checkPhaseTransitions(currentState, undefined);
      expect(violations).toEqual([]);
    });

    it('should allow full phase cycle', () => {
      const phases = [
        GamePhase.Initiative,
        GamePhase.Movement,
        GamePhase.WeaponAttack,
        GamePhase.Heat,
        GamePhase.End,
      ];

      for (let i = 0; i < phases.length - 1; i++) {
        const currentState = createMinimalGameState({ phase: phases[i + 1] });
        const previousState = createMinimalGameState({ phase: phases[i] });

        const violations = checkPhaseTransitions(currentState, previousState);
        expect(violations).toEqual([]);
      }
    });
  });
});
