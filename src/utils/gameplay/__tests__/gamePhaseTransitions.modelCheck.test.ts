import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import { GamePhase } from '@/types/gameplay';

import {
  GAME_PHASE_ORDER,
  isLegalPhaseTransition,
  isTurnBoundary,
  nextPhase,
} from '../gamePhaseTransitions';

interface IPhaseClock {
  readonly phase: GamePhase;
  readonly turnMod2: 0 | 1;
}

describe('gamePhaseTransitions exhaustive BFS model check', () => {
  it('proves total single-edge 6-cycle, turn-boundary monotonicity, and deadlock freedom', () => {
    const result = verifyStateMachine<IPhaseClock, GamePhase>({
      initialState: { phase: GamePhase.Initiative, turnMod2: 0 },
      actions: GAME_PHASE_ORDER,
      step: (state, targetPhase) => {
        if (!isLegalPhaseTransition(state.phase, targetPhase)) {
          return null;
        }
        const crossed = isTurnBoundary(state.phase, targetPhase);
        const turnMod2: 0 | 1 = crossed
          ? state.turnMod2 === 0
            ? 1
            : 0
          : state.turnMod2;
        return { phase: targetPhase, turnMod2 };
      },
      stateKey: (s) => `${s.phase}:${s.turnMod2}`,
      invariants: [
        {
          name: 'phase-has-unique-legal-successor',
          check: (s) => {
            const legalTargets = GAME_PHASE_ORDER.filter((to) =>
              isLegalPhaseTransition(s.phase, to),
            );
            return (
              legalTargets.length === 1 &&
              legalTargets[0] === nextPhase(s.phase)
            );
          },
        },
      ],
      transitionInvariants: [
        {
          name: 'turn-boundary-iff-end-to-initiative',
          check: (from, to) =>
            isTurnBoundary(from.phase, to) ===
            (from.phase === GamePhase.End && to === GamePhase.Initiative),
        },
      ],
      checkDeadlocks: true,
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result).toEqual({
      proved: true,
      truncated: false,
      // 6 phases x 2 turn parities = 12 states, 12 edges (exact 6-cycle)
      statesExplored: 12,
      transitionsExplored: 12,
      maxDepthReached: 11,
      terminalStatesFound: 0,
    });
  });
});
