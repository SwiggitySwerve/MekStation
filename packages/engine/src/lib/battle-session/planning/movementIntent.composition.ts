/**
 * Reads of a composed Movement Intent: the drafted same-hex turn,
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
  type IUnitGameState,
  type PostureActionType,
} from '@/types/gameplay';
import { oppositeFacing } from '@/utils/gameplay/movement/backwardMove';
import { STANDING_HULL_DOWN_ENTRY_MP_COST } from '@/utils/gameplay/movement/hullDownExit';
import { jumpLegMpCost } from '@/utils/gameplay/movement/intentRouting';
import { moveGears } from '@/utils/gameplay/movement/mixedMove';
import { postureMoveRefusal } from '@/utils/gameplay/movement/postureMove';
import { orderStaysDown } from '@/utils/gameplay/movement/proneTurn';
import { itemAt } from '@/utils/indexed';

export type LocomotionItem = Extract<IIntentItem, { kind: 'locomotion' }>;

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

/**
 * Whether the draft leaves a unit that is down where it lies: it turns while
 * prone, or has no route and no order for how the unit ends up, and only
 * Evades or (hull down) turns (MoveStep.java:2437-2445). `turning` asks about
 * a draft that is about to turn in its hex.
 */
export function staysDown(
  state: IMovementIntentState,
  unit: Parameters<typeof orderStaysDown>[0] | undefined,
  turning = selectSameHexTurn(state) !== undefined,
): boolean {
  if (turnsWhileProne(state)) return true;
  if (!unit) return false;
  const leavesItDown = state.items.every((item) =>
    item.kind === 'posture' ? item.action === 'EVADE' : item.legs.length === 0,
  );
  return (
    leavesItDown &&
    orderStaysDown(unit, {
      evades: draftsPosture(state, 'EVADE'),
      turns: turning,
    })
  );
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
    if (item.kind === 'posture') return total + postureMpCost(state, item);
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
  /** A prone or hull-down unit turns or Evades in its hex and stays down. */
  readonly stayProne?: true;
  readonly standUpMode?: 'careful';
  readonly hullDownEntryAttempt?: true;
  readonly goProneAttempt?: true;
}

/** Whether the draft holds this posture order. */
export function draftsPosture(
  state: IMovementIntentState,
  action: PostureActionType,
): boolean {
  return state.items.some(
    (item) => item.kind === 'posture' && item.action === action,
  );
}

/** What the drafted posture orders add to the declaration. */
function postureOrders(
  state: IMovementIntentState,
  unit?: Parameters<typeof orderStaysDown>[0],
) {
  return {
    ...(staysDown(state, unit) ? { stayProne: true as const } : {}),
    ...(draftsPosture(state, 'CAREFUL_STAND')
      ? { standUpMode: 'careful' as const }
      : {}),
    ...(draftsPosture(state, 'HULL_DOWN')
      ? { hullDownEntryAttempt: true as const }
      : {}),
    ...(draftsPosture(state, 'GO_PRONE')
      ? { goProneAttempt: true as const }
      : {}),
  };
}

/** Why no movement mode can declare the drafted orders together, or null. */
export function draftRefusal(
  state: IMovementIntentState,
  unit: Pick<IUnitGameState, 'hullDown'> | undefined,
): string | null {
  const move = state.items.find(
    (item): item is LocomotionItem => item.kind === 'locomotion',
  );
  const leavesHex = (move?.legs.length ?? 0) > 0;
  return postureMoveRefusal({
    ...postureOrders(state),
    leavesHex,
    hullDown: unit?.hullDown,
  });
}

/**
 * The MP a posture row costs. Going hull down after a move or a turn is paid
 * from the feet, whatever the unit's posture when the order was picked.
 */
export function postureMpCost(
  state: IMovementIntentState,
  item: Extract<IIntentItem, { kind: 'posture' }>,
): number {
  return item.action === 'HULL_DOWN' &&
    state.items.some((other) => other.kind === 'locomotion')
    ? STANDING_HULL_DOWN_ENTRY_MP_COST
    : item.mpCost;
}

/** The draft with Hull Down at the price it has once the unit moves first. */
export function pricedForLeaving(
  state: IMovementIntentState,
): IMovementIntentState {
  const dearer = (item: IIntentItem): boolean =>
    item.kind === 'posture' &&
    item.action === 'HULL_DOWN' &&
    item.mpCost !== STANDING_HULL_DOWN_ENTRY_MP_COST;
  return state.items.some(dearer)
    ? {
        ...state,
        items: state.items.map((item) =>
          dearer(item)
            ? { ...item, mpCost: STANDING_HULL_DOWN_ENTRY_MP_COST }
            : item,
        ),
      }
    : state;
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
  unit?: Parameters<typeof orderStaysDown>[0],
): IComposedMovementDeclaration | null {
  const planned = plannedMovementDeclaration(
    state,
    lockedMode,
    startHex,
    draftFacing(state, startFacing),
    unit,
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
 * The move that carries an extra order: the drafted drive in this mode, or with
 * nothing drafted one that stays in the hex.
 */
export function moveWithOrder(
  drafted: IComposedMovementDeclaration | null,
  unit: Pick<IUnitGameState, 'position' | 'facing'>,
  movementType: MovementType,
): IComposedMovementDeclaration {
  const stays = {
    destination: unit.position,
    facing: unit.facing,
    path: [unit.position],
  };
  return {
    ...(drafted ?? stays),
    movementType:
      drafted?.movementType === MovementType.Evade
        ? MovementType.Evade
        : movementType,
  };
}

/**
 * Translate a composed movement intent + the player's locked-in mode into the
 * single `applyMovement`-shaped declaration: the unit's start hex, then the
 * locomotion legs' routed paths, none of which includes its own origin.
 * Posture-only intents declare a zero-hex move there, like `standActiveUnit`.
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
  unit?: Parameters<typeof orderStaysDown>[0],
): IComposedMovementDeclaration | null {
  const locomotion = state.items.find(
    (item): item is LocomotionItem => item.kind === 'locomotion',
  );
  const hasPosture = state.items.some((item) => item.kind === 'posture');
  const orders = postureOrders(state, unit);
  // Evading is a kind of movement, so it decides the declared type.
  const movementType = draftsPosture(state, 'EVADE')
    ? MovementType.Evade
    : lockedMode;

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
      movementType,
      path: [startHex],
      ...orders,
    };
  }

  if (!locomotion) {
    return {
      destination: startHex,
      facing: startFacing,
      movementType: hasPosture ? movementType : MovementType.Stationary,
      path: [startHex],
      ...orders,
    };
  }

  const path = movementLegPath(startHex, locomotion.legs);
  const destination = itemAt(path, path.length - 1);

  return {
    destination,
    facing: locomotion.finalFacing,
    movementType,
    path,
    ...orders,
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
