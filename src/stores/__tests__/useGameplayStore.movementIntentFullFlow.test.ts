/**
 * Intent-first movement through the store reducers: a prone unit with Walk 2 and
 * Run 3 composes a total of 3 MP, which leaves only Run.
 */

import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  selectBudgetOptions,
  selectLedgerTotalMp,
} from '@/lib/battle-session/planning/movementIntent';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GameEventType,
  MovementType,
  type ILocomotionLeg,
  type IMovementCapability,
} from '@/types/gameplay';

import { buildFakeSessionWithUnit } from './movementIntentFakeSession.test-helpers';

/** One routed locomotion leg (from → to) with its rules-derived MP cost. */
function routedLeg(
  fromHex: { q: number; r: number },
  toHex: { q: number; r: number },
  path: readonly { q: number; r: number }[],
  mpCost: number,
): ILocomotionLeg {
  return {
    from: { hex: fromHex, facingChange: 0 },
    to: { hex: toHex, facingChange: 0 },
    path,
    mpCost,
  };
}

describe('intent-first movement full flow (task 5.2)', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });

  afterEach(() => {
    useAnimationQueue.getState().reset();
  });

  it('composes Careful Stand + move, resolves Forced Mode Run, and Lock-In commits the sequence', () => {
    // Engine-crit-reduced runtime capability: Walk 2, Run 3, no jump — the exact
    // spec ledger scenario. currentHeat 0 so budgets read straight from the
    // capability (Walk 2 / Run 3) via movement-system getMaxMP.
    const capability: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
    };
    const budgetContext = { capability, currentHeat: 0 };
    const { session, movements } = buildFakeSessionWithUnit({
      isProne: true,
    });

    useGameplayStore.setState({
      interactiveSession: session,
      ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'unit-a' },
    });

    // --- Compose: Careful Stand (2 MP) --------------------------------------
    // Posture cost 2 MP comes from movement-system (Careful Stand entry cost).
    let composed = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'CAREFUL_STAND',
      2,
    );

    // Ledger scenario: total 2 → Walk exactly exhausted, Run 1 to spare.
    expect(selectLedgerTotalMp(composed)).toBe(2);
    let budgets = selectBudgetOptions(composed, budgetContext);
    expect(budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject({
      budgetMp: 2,
      affordable: true,
    });
    expect(budgets.find((b) => b.mode === MovementType.Run)).toMatchObject({
      budgetMp: 3,
      affordable: true,
    });

    // --- Compose: a routed 1 MP move leg (unit → {1,0}) ---------------------
    // Placing this waypoint pushes the composed total to 3 MP. The leg cost is
    // rules-derived (phase-2 routing / movement-system terrain cost), not local.
    composed = appendWaypointReducer(
      composed,
      routedLeg({ q: 0, r: 0 }, { q: 1, r: 0 }, [{ q: 1, r: 0 }], 1),
      Facing.North,
    );

    expect(selectLedgerTotalMp(composed)).toBe(3);

    // --- Live Intersection → Forced Mode Run --------------------------------
    // Total 3: Walk (2) can no longer afford; Run (3) is the ONLY affordable
    // budget → the Budget Resolver presents Forced Mode Run (single option).
    budgets = selectBudgetOptions(composed, budgetContext);
    expect(budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject({
      budgetMp: 2,
      affordable: false,
    });
    const affordable = selectBudgetOptions(composed, budgetContext).filter(
      (budget) => budget.affordable,
    );
    expect(affordable.map((b) => b.mode)).toEqual([MovementType.Run]);
    // Forced Mode = exactly one affordable budget.
    expect(affordable).toHaveLength(1);
    // Run consequence lines come from movement-system: heat 2, +2 attacker to-hit.
    expect(affordable[0]).toMatchObject({
      heatGenerated: 2,
      attackerToHitModifier: 2,
    });

    // --- Explicit Lock-In commits the whole sequence atomically -------------
    // The resolver never auto-picks; the player explicitly locks Run, then
    // commits. commitComposedMovement stages the equivalent planned movement and
    // delegates to the legacy commit path (byte-identical animation / events).
    useGameplayStore.getState().lockIn(MovementType.Run);
    expect(useGameplayStore.getState().movementIntent.lockedMode).toBe(
      MovementType.Run,
    );

    useGameplayStore
      .getState()
      .commitComposedMovement(composed, MovementType.Run);

    // One movement declaration entered the existing declaration path: the whole
    // sequence (Careful Stand posture + the routed move) commits as a single
    // Run move from {0,0} → {1,0}, path prefixed with the start hex.
    expect(movements).toHaveLength(1);
    expect(movements[0]).toEqual({
      unitId: 'unit-a',
      to: { q: 1, r: 0 },
      facing: Facing.North,
      type: MovementType.Run,
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    });

    // A MovementDeclared event was emitted through the real commit path.
    expect(
      session
        .getSession()
        .events.filter(
          (event) => event.type === GameEventType.MovementDeclared,
        ),
    ).toHaveLength(1);

    // --- Composition resets for the next activation -------------------------
    expect(useGameplayStore.getState().movementIntent).toEqual({
      items: [],
      lockedMode: null,
    });
  });
});
