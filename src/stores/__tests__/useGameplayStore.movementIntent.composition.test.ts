/**
 * Composition reads moved out of `useGameplayStore.movementIntent`: the facade
 * re-exports the same functions, and a Jump budget's ledger leaves out the
 * final-facing turn (MegaMek 48fcb2f64 `TurnStep.java:76-79`, `isJumping`)
 * while ground budgets pay it.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { ILocomotionLeg } from '@/types/gameplay';

import * as facade from '@/stores/useGameplayStore.movementIntent';
import * as composition from '@/stores/useGameplayStore.movementIntent.composition';
import { Facing, MovementType } from '@/types/gameplay';

const leg: ILocomotionLeg = {
  from: { hex: { q: 0, r: 0 }, facingChange: 0 },
  to: { hex: { q: 0, r: -2 }, facingChange: 0 },
  path: [
    { q: 0, r: -1 },
    { q: 0, r: -2 },
  ],
  mpCost: 2,
};

describe('movement intent composition reads', () => {
  it('the facade re-exports the moved functions unchanged', () => {
    expect(facade.selectLedgerTotalMp).toBe(composition.selectLedgerTotalMp);
    expect(facade.selectLedgerTotalMpForMode).toBe(
      composition.selectLedgerTotalMpForMode,
    );
    expect(facade.selectSameHexTurn).toBe(composition.selectSameHexTurn);
    expect(facade.isSameHexTurnItem).toBe(composition.isSameHexTurnItem);
    expect(facade.selectIntentWithoutSameHexTurn).toBe(
      composition.selectIntentWithoutSameHexTurn,
    );
    expect(facade.intentToMovementDeclaration).toBe(
      composition.intentToMovementDeclaration,
    );
  });

  it('a Jump ledger leaves out the final-facing turn; ground ledgers pay it', () => {
    const routed = facade.appendWaypointReducer(
      facade.INITIAL_MOVEMENT_INTENT_STATE,
      leg,
      Facing.North,
    );
    const turned = facade.setFinalFacingReducer(routed, Facing.Southeast, 2);

    expect(composition.selectLedgerTotalMp(turned)).toBe(4);
    expect(
      composition.selectLedgerTotalMpForMode(turned, MovementType.Walk),
    ).toBe(4);
    expect(
      composition.selectLedgerTotalMpForMode(turned, MovementType.Run),
    ).toBe(4);
    expect(
      composition.selectLedgerTotalMpForMode(turned, MovementType.Jump),
    ).toBe(2);
  });
});
