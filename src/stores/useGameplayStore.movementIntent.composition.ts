/**
 * Reads of a composed Movement Intent (change
 * `tactical-movement-intent-composer`, design D5): the drafted same-hex turn,
 * the ledger MP totals and the single declaration Lock In commits. These are
 * pure functions of the stored `IMovementIntentState` (a Jump budget prices
 * legs by `jumpLegMpCost`, the price `routeLeg` gives a Jump leg);
 * the reducers and the budget projection in `useGameplayStore.movementIntent`
 * build on them, and that module re-exports the public ones.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import {
  MovementType,
  type Facing,
  type IHexCoordinate,
  type IIntentItem,
  type IMovementIntentState,
} from '@/types/gameplay';
import { jumpLegMpCost } from '@/utils/gameplay/movement/intentRouting';

export type LocomotionItem = Extract<IIntentItem, { kind: 'locomotion' }>;

// ---------------------------------------------------------------------------
// Drafted same-hex turn
// ---------------------------------------------------------------------------

/**
 * A drafted same-hex turn ("Turn in place"): a locomotion item with no legs
 * whose `finalFacing` differs from the unit's start facing.
 */
export function isSameHexTurnItem(item: IIntentItem): item is LocomotionItem {
  return item.kind === 'locomotion' && item.legs.length === 0;
}

/** The drafted same-hex turn, if the composition holds one. */
export function selectSameHexTurn(
  state: IMovementIntentState,
): LocomotionItem | undefined {
  return state.items.find(isSameHexTurnItem);
}

/**
 * The composition a new waypoint routes from: appending replaces a drafted
 * same-hex turn (`appendWaypointReducer` drops its facing and cost), so
 * routing, envelopes and hover price the next leg without it.
 */
export function selectIntentWithoutSameHexTurn(
  state: IMovementIntentState,
): IMovementIntentState {
  const items = withoutSameHexTurn(state.items);
  return items === state.items ? state : { ...state, items };
}

/**
 * Drop a drafted same-hex turn. Its turning MP was priced for the posture
 * state at the time it was picked (turns after standing are free), so a
 * posture edit clears it rather than leave a stale price; the player picks
 * the facing again.
 */
export function withoutSameHexTurn(
  items: readonly IIntentItem[],
): readonly IIntentItem[] {
  return items.some(isSameHexTurnItem)
    ? items.filter((item) => !isSameHexTurnItem(item))
    : items;
}

// ---------------------------------------------------------------------------
// Ledger totals
// ---------------------------------------------------------------------------

/**
 * Sum the MP cost of every composed Intent Item. Posture items contribute
 * their `mpCost`; a locomotion item contributes the sum of its legs' `mpCost`
 * plus the turning MP of its final facing. All leg / posture / facing costs
 * originate from `movement-system`.
 */
export function selectLedgerTotalMp(state: IMovementIntentState): number {
  return selectLedgerTotalMpForMode(state, MovementType.Walk);
}

/** The ledger and the individual display rows share these two charges. */
export function locomotionCostsForMode(
  item: LocomotionItem,
  mode: MovementType,
): { readonly travelMp: number; readonly turnMp: number } {
  if (mode === MovementType.Jump) {
    return { travelMp: composedJumpHexes(item), turnMp: 0 };
  }
  return {
    travelMp: item.legs.reduce((sum, leg) => sum + leg.mpCost, 0),
    turnMp: item.finalFacingMpCost ?? 0,
  };
}

/**
 * The ledger total a budget is checked against. Ground budgets pay the
 * routed legs' `mpCost` and the final-facing turn. A Jump budget prices each
 * leg as a jump between its anchors (`jumpLegMpCost`, one MP per hex, MegaMek
 * 48fcb2f64 `MoveStep.java:3293,3382-3384`) whatever mode routed it, and pays
 * nothing to turn (`TurnStep.java:77-79`, `isJumping`), as Lock In prices it.
 * Legs are charged one by one, so a dogleg costs at least the straight jump.
 * Posture items keep their own `mpCost`.
 */
export function selectLedgerTotalMpForMode(
  state: IMovementIntentState,
  mode: MovementType,
): number {
  return state.items.reduce((total, item) => {
    if (item.kind === 'posture') return total + item.mpCost;
    const { travelMp, turnMp } = locomotionCostsForMode(item, mode);
    return total + travelMp + turnMp;
  }, 0);
}

/**
 * The hexes a Jump crosses along the composed Locomotion Path: each leg's
 * jump distance (`jumpLegMpCost`), summed. Jump MP and jump heat both scale
 * with it.
 */
export function composedJumpHexes(
  locomotion: LocomotionItem | undefined,
): number {
  if (!locomotion) return 0;
  return locomotion.legs.reduce(
    (hexes, leg) => hexes + jumpLegMpCost(leg.from.hex, leg.to.hex),
    0,
  );
}

// ---------------------------------------------------------------------------
// Commit translation (task 1.4)
// ---------------------------------------------------------------------------

/**
 * The single movement declaration the composed intent commits into the
 * existing movement path. Shaped to match the arguments the legacy
 * `commitPlannedMovement` feeds to `interactiveSession.applyMovement`, so the
 * new path produces a byte-identical declaration for an equivalent simple move.
 */
export interface IComposedMovementDeclaration {
  readonly destination: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  /** Full hex path, prefixed with the unit's start hex (matches legacy path). */
  readonly path: readonly IHexCoordinate[];
}

/**
 * Translate a composed movement intent + the player's locked-in mode into the
 * single `applyMovement`-shaped declaration. The locomotion legs' routed paths
 * (built in phase 2 by the same pathfinder the legacy hover-preview uses) are
 * concatenated, de-duplicating the shared anchor hex between consecutive legs,
 * and prefixed with the unit's start hex — exactly the `path` array the legacy
 * `IPlannedMovement` carries. Posture-only intents (no locomotion) declare a
 * zero-hex move at the start hex, mirroring `standActiveUnit`.
 *
 * An empty composition declares a zero-hex Stationary move whatever budget
 * was highlighted, so a 0 MP unit (heat 20) can finish its activation (L0-04).
 *
 * A drafted same-hex turn declares a zero-hex move at the start hex with the
 * chosen facing under the locked ground mode. It returns `null` under Jump or
 * Stationary, which would otherwise commit the turn free or reject it.
 *
 * @spec openspec/specs/movement-system/spec.md (Stationary unit generates no movement heat)
 * @spec openspec/specs/tactical-movement-intent/spec.md (Budget Resolver and Explicit Lock-In)
 */
export function intentToMovementDeclaration(
  state: IMovementIntentState,
  lockedMode: MovementType,
  startHex: IHexCoordinate,
  startFacing: Facing,
): IComposedMovementDeclaration | null {
  const locomotion = state.items.find(
    (item): item is LocomotionItem => item.kind === 'locomotion',
  );
  const hasPosture = state.items.some((item) => item.kind === 'posture');

  if (locomotion && locomotion.legs.length === 0) {
    if (
      lockedMode === MovementType.Jump ||
      lockedMode === MovementType.Stationary
    ) {
      return null;
    }
    return {
      destination: startHex,
      facing: locomotion.finalFacing,
      movementType: lockedMode,
      path: [startHex],
    };
  }

  if (!locomotion) {
    // Posture-only (or empty) composition: declare a zero-hex move in place.
    // With nothing composed at all the unit stood still -> Stationary.
    return {
      destination: startHex,
      facing: startFacing,
      movementType: hasPosture ? lockedMode : MovementType.Stationary,
      path: [startHex],
    };
  }

  // Concatenate leg paths. Each leg's `path` is inclusive of its `to` anchor
  // and excludes its `from`, so prefixing the unit's start hex yields the full
  // ordered path the legacy planner produces.
  const path: IHexCoordinate[] = [startHex];
  for (const leg of locomotion.legs) {
    path.push(...leg.path);
  }
  const destination = path[path.length - 1];

  return {
    destination,
    facing: locomotion.finalFacing,
    movementType: lockedMode,
    path,
  };
}
