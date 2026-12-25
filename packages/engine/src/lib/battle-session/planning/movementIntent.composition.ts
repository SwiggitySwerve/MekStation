/**
 * Reads of a composed Movement Intent (change
 * `tactical-movement-intent-composer`, design D5): the drafted same-hex turn,
 * the ledger MP totals and the single declaration Lock In commits. These are
 * pure functions of the stored `IMovementIntentState` (a Jump budget prices
 * legs by `jumpLegMpCost`, the price `routeLeg` gives a Jump leg);
 * the reducers and the budget projection in `movementIntent`
 * build on them, and that module re-exports the public ones.
 */

import {
  MovementType,
  type Facing,
  type IHexCoordinate,
  type IIntentItem,
  type ILocomotionLeg,
  type IMovementIntentState,
} from '@/types/gameplay';
import { oppositeFacing } from '@/utils/gameplay/movement/backwardMove';
import { jumpLegMpCost } from '@/utils/gameplay/movement/intentRouting';
import { moveGears } from '@/utils/gameplay/movement/mixedMove';
import { itemAt } from '@/utils/indexed';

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

/**
 * The draft turns a prone unit in its hex without getting it up: its only
 * move is then a same-hex turn (`movement/proneTurn.ts`).
 */
export function turnsWhileProne(state: IMovementIntentState): boolean {
  return state.items.some(isProneTurnItem);
}

export function isProneTurnItem(item: IIntentItem): boolean {
  return item.kind === 'posture' && item.action === 'TURN_PRONE';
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

/**
 * The chosen budget can differ from the one used to route a leg. A jump
 * uses the two anchors, while ground travel keeps the routed price.
 */
export function legMpCostForMode(
  leg: ILocomotionLeg,
  mode: MovementType = MovementType.Walk,
): number {
  return mode === MovementType.Jump
    ? jumpLegMpCost(leg.from.hex, leg.to.hex)
    : leg.mpCost;
}

export function turnMpCostForMode(
  groundCost: number,
  mode: MovementType = MovementType.Walk,
): number {
  return mode === MovementType.Jump ? 0 : groundCost;
}

/** The ledger and the individual display rows share these two charges. */
export function locomotionCostsForMode(
  item: LocomotionItem,
  mode: MovementType,
): { readonly travelMp: number; readonly turnMp: number } {
  return {
    travelMp: item.legs.reduce(
      (sum, leg) => sum + legMpCostForMode(leg, mode),
      0,
    ),
    turnMp: turnMpCostForMode(item.finalFacingMpCost ?? 0, mode),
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
  return locomotion
    ? locomotionCostsForMode(locomotion, MovementType.Jump).travelMp
    : 0;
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
  readonly backward?: true;
  /** Path indexes walked backwards when the legs mix the two directions. */
  readonly backwardHexes?: readonly number[];
  /** A prone unit turns in its hex and does not get up. */
  readonly stayProne?: true;
}

/** The draft's path indexes that belong to a leg walked backwards. */
export function draftBackwardHexes(
  state: IMovementIntentState,
): readonly number[] {
  const hexes: number[] = [];
  let index = 0;
  for (const item of state.items) {
    if (item.kind !== 'locomotion') continue;
    for (const leg of item.legs) {
      for (let step = 0; step < leg.path.length; step += 1) {
        index += 1;
        if (leg.backward) hexes.push(index);
      }
    }
  }
  return hexes;
}

/** Whether a leg goes the other way from the direction now being planned. */
export function isGearedDraft(state: IMovementIntentState): boolean {
  return state.items.some(
    (item) =>
      item.kind === 'locomotion' &&
      item.legs.some(
        (leg) => Boolean(leg.backward) !== Boolean(state.backward),
      ),
  );
}

/**
 * A facing as the draft holds it: a draft now planning backwards keeps the
 * facing of travel, so the unit's own facing is turned round. The same call
 * turns it back.
 */
export function draftFacing(
  state: IMovementIntentState,
  facing: Facing,
): Facing {
  return state.backward ? oppositeFacing(facing) : facing;
}

/**
 * The order Lock In gives for the draft: its facings turned back to the
 * unit's own, and its backward legs named. Leaving no hex is never a
 * backward move.
 */
export function intentToMovementDeclaration(
  state: IMovementIntentState,
  lockedMode: MovementType,
  startHex: IHexCoordinate,
  startFacing: Facing,
): IComposedMovementDeclaration | null {
  const planned = plannedMovementDeclaration(
    state,
    lockedMode,
    startHex,
    draftFacing(state, startFacing),
  );
  if (!planned) return null;
  const gears = moveGears(planned.path, draftBackwardHexes(state));
  return {
    ...planned,
    facing: draftFacing(state, planned.facing),
    ...(gears.kind === 'backward' ? { backward: true } : {}),
    ...(gears.kind === 'mixed' ? { backwardHexes: gears.backwardHexes } : {}),
  };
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
 * `startFacing` and the result are the facings the draft is planned with.
 */
export function plannedMovementDeclaration(
  state: IMovementIntentState,
  lockedMode: MovementType,
  startHex: IHexCoordinate,
  startFacing: Facing,
): IComposedMovementDeclaration | null {
  const locomotion = state.items.find(
    (item): item is LocomotionItem => item.kind === 'locomotion',
  );
  const hasPosture = state.items.some((item) => item.kind === 'posture');
  const stays = turnsWhileProne(state) ? { stayProne: true as const } : {};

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
      ...stays,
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
      ...stays,
    };
  }

  const path = movementLegPath(startHex, locomotion.legs);
  const destination = itemAt(path, path.length - 1);

  return {
    destination,
    facing: locomotion.finalFacing,
    movementType: lockedMode,
    path,
  };
}

/** A leg omits its start. Preserve the exact ordered path for drawing and committing. */
export function movementLegPath(
  startHex: IHexCoordinate,
  legs: LocomotionItem['legs'],
): readonly [IHexCoordinate, ...IHexCoordinate[]] {
  const path: [IHexCoordinate, ...IHexCoordinate[]] = [startHex];
  for (const leg of legs) path.push(...leg.path);
  return path;
}
