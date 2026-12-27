/**
 * C7 characterization (state-machine audit, Wave 2 #16): the runner's turn
 * loop against the reducer, using the real `SimulationRunner.run`.
 *
 * Pins what the field-level file cannot, DIVERGENCE D5: WHEN the reset runs.
 * MegaMek 48fcb2f64 calls `resetEntityRound` on every INITIATIVE phase
 * including round 1 (TWPhasePreparationManager.java:77-84), so `Entity.newRound`
 * runs before round 1. The runner resets before turn 1; the reducer has no
 * turn-1 boundary and first resets at turn 2.
 *
 * The runner is driven by `StandStillAIPlayer`, so nothing but the reset
 * itself touches per-turn fields. The real-bot corpus is in
 * SimulationRunner.replayScope.test.ts, and runnerLogFold.test.ts compares the
 * fold with the running state at every phase boundary.
 */

import {
  GamePhase,
  LockState,
  MovementType,
  type IGameState,
  type IPendingPSR,
} from '@/types/gameplay';
import { createPhaseChangedEvent } from '@/utils/gameplay/gameEvents/turnPhase';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  runtimeMovementUnit,
  stateWithUnit,
} from '@/utils/gameplay/gameState/__tests__/runtimeMovementState.helpers';

import { StandStillAIPlayer } from '../../ai/StandStillAIPlayer';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { SimulationRunner } from '../SimulationRunner';
import { resetTurnState } from '../SimulationRunnerState';

jest.mock('../SimulationRunnerState', () => {
  const actual = jest.requireActual('../SimulationRunnerState');
  return { ...actual, resetTurnState: jest.fn(actual.resetTurnState) };
});

const CONFIG = {
  seed: 7001,
  turnLimit: 3,
  unitCount: { player: 1, opponent: 1 },
  mapRadius: 5,
};

function runThreeStandStillTurns() {
  new SimulationRunner(
    CONFIG.seed,
    new InvariantRunner(),
    undefined,
    () => new StandStillAIPlayer(),
  ).run(CONFIG);
}

describe('runner turn loop vs reducer: DIVERGENCE D5 (turn-1 reset)', () => {
  it('runner: resetTurnState runs at the top of turns 1, 2 and 3', () => {
    jest.mocked(resetTurnState).mockClear();
    runThreeStandStillTurns();
    expect(
      jest.mocked(resetTurnState).mock.calls.map(([state]) => state.turn),
    ).toEqual([1, 2, 3]);
  });

  it('reducer: no reset happens in turn 1; the first boundary is turn 2', () => {
    const seeded = runtimeMovementUnit({
      id: 'u1',
      hasMASC: true,
      activeMASC: true,
      mascUsedThisTurn: true,
      mascTurnsUsed: 2,
      empShutdownTurns: 2,
      pendingPSRs: [
        {
          entityId: 'u1',
          reason: 'seeded',
          additionalModifier: 0,
          triggerSource: 'attack',
        } satisfies IPendingPSR,
      ],
      movementThisTurn: MovementType.Walk,
      lockState: LockState.Pending,
    });
    let state: IGameState = {
      ...stateWithUnit(seeded),
      turn: 1,
      phase: GamePhase.Initiative,
    };
    for (const [from, to] of [
      [GamePhase.Initiative, GamePhase.Movement],
      [GamePhase.Movement, GamePhase.WeaponAttack],
    ] as const) {
      state = applyEvent(
        state,
        createPhaseChangedEvent('c7-d5', 1, 1, from, to),
      );
    }
    // Turn 1: seeded counters and queue are untouched by the reducer...
    expect(state.units.u1).toMatchObject({
      mascTurnsUsed: 2,
      empShutdownTurns: 2,
    });
    expect(state.units.u1.pendingPSRs).toHaveLength(1);
    // ...whereas the runner's reset, called at turn 1, would advance them.
    const runnerTurn1 = resetTurnState({ ...state, turn: 1 }).units.u1;
    expect(runnerTurn1).toMatchObject({
      mascTurnsUsed: 3,
      empShutdownTurns: 1,
      pendingPSRs: [],
    });
  });
});
