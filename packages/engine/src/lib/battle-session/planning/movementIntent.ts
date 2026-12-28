/**
 * Movement Intent slice.
 *
 * Pure reducers over the stored `IMovementIntentState` (`items` + `lockedMode`)
 * plus derived selectors that total the composed ledger and project the
 * still-affordable Movement Budgets. Every MP / heat / to-hit value is sourced
 * from existing `movement-system` code paths (`getMaxMP`,
 * `getHeatMovementPenalty`, `calculateMovementHeat`,
 * `calculateAttackerMovementModifier`) — there is NO UI-local movement math in
 * this module.
 *
 * The reducers are shaped to fold into the Zustand store body via `set`/`get`
 * (see `useGameplayStore.ts`), but are exported as standalone pure functions so
 * they are unit-testable without instantiating the store.
 *
 * The reads that need no rules context (the drafted same-hex turn, ledger
 * totals and the commit declaration) live in
 * `movementIntent.composition` and are re-exported here.
 */

import { getHeatMovementPenalty } from '@/constants/heat';
import {
  draftRefusal,
  draftsPosture,
  isProneTurnItem,
  staysDown,
  composedJumpHexes,
  draftFacing,
  intentToMovementDeclaration,
  isGearedDraft,
  plannedMovementDeclaration,
  selectLedgerTotalMpForMode,
  selectSameHexTurn,
  withoutSameHexTurn,
  type LocomotionItem,
} from '@/lib/battle-session/planning/movementIntent.composition';
import {
  MovementType,
  type IBudgetOption,
  type IEnvironmentalConditions,
  type IGameSession,
  type IHexGrid,
  type IIntentItem,
  type IMovementCapability,
  type IMovementIntentState,
  type IUnitGameState,
  type MovementHeatProfile,
  type PostureActionType,
} from '@/types/gameplay';
import { forecastAcceptedMove } from '@/utils/gameplay/movement/acceptedMoveForecast';
import {
  backwardMover,
  mayMoveBackward,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import {
  getsUpForOrder,
  standUpHeatCost,
} from '@/utils/gameplay/movement/declaredHeat';
import { resolveMovementCapabilityWithUnitLegProfile } from '@/utils/gameplay/movement/lateralShift';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';
import {
  calculateAttackerMovementModifier,
  calculateMovementHeat,
} from '@/utils/gameplay/movement/modifiers';
import {
  movingOnRefusal,
  mpSpentBeforeFall,
} from '@/utils/gameplay/movement/movingOnAfterFall';
import { postureInPlaceAnswer } from '@/utils/gameplay/movement/postureInPlace';
import {
  inPlacePostureGait,
  moverBeforeProne,
} from '@/utils/gameplay/movement/postureMove';
import { proneTurnRefusal } from '@/utils/gameplay/movement/proneTurn';
import { destroyedGyroBlockedReason } from '@/utils/gameplay/movement/runtimeCapability';
import { sprintBlockedReason } from '@/utils/gameplay/movement/sprint';
import {
  hasPendingStandaloneStandUp,
  jumpPostureBlockedReason,
  resolveStandingPostureAccounting,
} from '@/utils/gameplay/movement/standaloneStandUp';
import { getEnvironmentalMaxMP } from '@/utils/gameplay/movement/validation';
import { isCarefulStand } from '@/utils/gameplay/standUpRules';

export {
  draftRefusal,
  draftsPosture,
  intentToMovementDeclaration,
  moveWithOrder,
  postureMpCost,
  isProneTurnItem,
  isSameHexTurnItem,
  selectIntentWithoutSameHexTurn,
  selectLedgerTotalMp,
  selectLedgerTotalMpForMode,
  selectSameHexTurn,
  staysDown,
  turnsWhileProne,
  type IComposedMovementDeclaration,
} from '@/lib/battle-session/planning/movementIntent.composition';

/** Empty composition: no intent items, no locked mode. */
export const INITIAL_MOVEMENT_INTENT_STATE: IMovementIntentState = {
  items: [],
  lockedMode: null,
};

function withoutProneTurn(
  items: readonly IIntentItem[],
): readonly IIntentItem[] {
  return items.some(isProneTurnItem)
    ? items.filter((item) => !isProneTurnItem(item))
    : items;
}

/**
 * Append a Posture Action Intent Item with its rules-derived MP cost. The cost
 * MUST come from the caller (a `movement-system` posture-cost helper); this
 * reducer never derives cost itself. A draft holds one order for how the unit
 * ends up, so a new one replaces it; Evade goes with any of them.
 */
export function addPostureActionReducer(
  state: IMovementIntentState,
  action: PostureActionType,
  mpCost: number,
): IMovementIntentState {
  const item: IIntentItem = { kind: 'posture', action, mpCost };
  // Turning while prone is a whole order: it replaces the rest of the draft,
  // and any other posture replaces it.
  const items =
    action === 'TURN_PRONE'
      ? []
      : withoutProneTurn(withoutSameHexTurn(state.items)).filter(
          (other) =>
            other.kind !== 'posture' ||
            (other.action === 'EVADE') !== (action === 'EVADE'),
        );
  return {
    ...state,
    items: [...items, item],
    ...(items !== state.items ? { lockedMode: null } : {}),
  };
}

/**
 * Remove the Intent Item at `index`. Out-of-range indices are a no-op so the
 * caller never has to guard. Removing an item clears any locked mode because
 * the composition changed under it.
 */
export function removeIntentItemReducer(
  state: IMovementIntentState,
  index: number,
): IMovementIntentState {
  const removed = state.items[index];
  if (!removed) return state;
  const remaining = state.items.filter((_, i) => i !== index);
  const items =
    removed.kind === 'posture' ? withoutSameHexTurn(remaining) : remaining;
  return { ...state, items, lockedMode: null };
}

/**
 * Append a Waypoint to the (single) Locomotion Path Intent Item. When no
 * locomotion item exists yet, one is created with the leg's routed path;
 * otherwise the leg is appended to the existing item's legs. The leg carries
 * its rules-derived `mpCost` from the caller (the waypoint routing engine).
 * `finalFacing` tracks the facing picked at the newest waypoint.
 */
export function appendWaypointReducer(
  state: IMovementIntentState,
  leg: Extract<IIntentItem, { kind: 'locomotion' }>['legs'][number],
  finalFacing: Extract<IIntentItem, { kind: 'locomotion' }>['finalFacing'],
): IMovementIntentState {
  // A destination gets a prone unit up, so it replaces a drafted prone turn.
  const planned = withoutProneTurn(state.items);
  const locomotionIndex = planned.findIndex(
    (item) => item.kind === 'locomotion',
  );
  const geared = state.backward ? { ...leg, backward: true as const } : leg;

  if (locomotionIndex === -1) {
    const item: IIntentItem = {
      kind: 'locomotion',
      legs: [geared],
      finalFacing,
    };
    return { ...state, items: [...planned, item], lockedMode: null };
  }

  const existing = planned[locomotionIndex] as Extract<
    IIntentItem,
    { kind: 'locomotion' }
  >;
  const updated: IIntentItem = {
    kind: 'locomotion',
    legs: [...existing.legs, geared],
    finalFacing,
  };
  const items = planned.map((item, i) =>
    i === locomotionIndex ? updated : item,
  );
  return { ...state, items, lockedMode: null };
}

/**
 * Pop the most recent Waypoint (last leg) from the Locomotion Path. Popping the
 * only leg removes the whole locomotion Intent Item, restoring the prior
 * composition state exactly. `finalFacing` reverts to the leg now at the end of
 * the path (its `to` waypoint has no facing on its own, so callers pass the
 * facing to restore; when the item is emptied the facing is moot). No-op when
 * there is no locomotion item.
 */
export function popWaypointReducer(
  state: IMovementIntentState,
  restoredFinalFacing: Extract<
    IIntentItem,
    { kind: 'locomotion' }
  >['finalFacing'],
): IMovementIntentState {
  const locomotionIndex = state.items.findIndex(
    (item) => item.kind === 'locomotion',
  );
  if (locomotionIndex === -1) return state;

  const existing = state.items[locomotionIndex] as Extract<
    IIntentItem,
    { kind: 'locomotion' }
  >;
  if (existing.legs.length <= 1) {
    const items = state.items.filter((_, i) => i !== locomotionIndex);
    return { ...state, items, lockedMode: null };
  }

  const updated: IIntentItem = {
    kind: 'locomotion',
    legs: existing.legs.slice(0, -1),
    finalFacing: restoredFinalFacing,
  };
  const items = state.items.map((item, i) =>
    i === locomotionIndex ? updated : item,
  );
  return { ...state, items, lockedMode: null };
}

/**
 * Set the final facing on the (single) Locomotion Path Intent Item, with the
 * turning MP it adds past the path end. The cost MUST come from the caller
 * (`finalFacingTurningMpCost`); this reducer never derives it. Appending or
 * popping a waypoint resets the facing to the path end, so those reducers drop
 * the cost.
 *
 * With no waypoint, a caller that passes the unit's `startFacing` drafts a
 * same-hex turn: a locomotion item with no legs. Picking the start facing
 * again removes it, restoring the prior empty or posture-only composition.
 * Without `startFacing` a composition with no locomotion item is unchanged.
 */
export function setFinalFacingReducer(
  state: IMovementIntentState,
  finalFacing: LocomotionItem['finalFacing'],
  finalFacingMpCost: number,
  startFacing?: LocomotionItem['finalFacing'],
): IMovementIntentState {
  const locomotionIndex = state.items.findIndex(
    (item) => item.kind === 'locomotion',
  );
  if (locomotionIndex === -1) {
    if (startFacing === undefined || finalFacing === startFacing) return state;
    const drafted: IIntentItem = {
      kind: 'locomotion',
      legs: [],
      finalFacing,
      finalFacingMpCost,
    };
    return { ...state, items: [...state.items, drafted], lockedMode: null };
  }

  const existing = state.items[locomotionIndex] as LocomotionItem;
  if (
    existing.legs.length === 0 &&
    startFacing !== undefined &&
    finalFacing === startFacing
  ) {
    const items = state.items.filter((_, i) => i !== locomotionIndex);
    return { ...state, items, lockedMode: null };
  }
  const updated: IIntentItem = { ...existing, finalFacing, finalFacingMpCost };
  const items = state.items.map((item, i) =>
    i === locomotionIndex ? updated : item,
  );
  return { ...state, items, lockedMode: null };
}

/**
 * Turn walking backwards on or off. The legs already placed keep their own
 * direction and the next one takes the new one. The picked final facing stays
 * the unit's, so it is turned round with the frame it is held in. A drafted
 * same-hex turn is dropped.
 */
export function setBackwardReducer(
  state: IMovementIntentState,
  backward: boolean,
): IMovementIntentState {
  if (Boolean(state.backward) === backward) return state;
  return {
    items: withoutSameHexTurn(state.items).map((item) =>
      item.kind === 'locomotion'
        ? { ...item, finalFacing: oppositeFacing(item.finalFacing) }
        : item,
    ),
    lockedMode: null,
    ...(backward ? { backward: true } : {}),
  };
}

/** Reset the composition to the empty state (used on activation change / commit). */
export function resetCompositionReducer(): IMovementIntentState {
  return INITIAL_MOVEMENT_INTENT_STATE;
}

/**
 * Set the locked-in mode. Lock-In is an explicit player choice among the
 * still-affordable budgets — the resolver never auto-picks — so this reducer
 * simply records the chosen mode. Commit-of-sequence is a separate action.
 */
export function lockInReducer(
  state: IMovementIntentState,
  mode: MovementType,
): IMovementIntentState {
  return { ...state, lockedMode: mode };
}

/**
 * The candidate movement modes projected as Movement Budgets. Walk/Run/Jump
 * are the intent-first budgets; Jump is only offered when the unit has jump MP,
 * and Sprint only under the optional rule (`sprintBlockedReason`).
 */
const CANDIDATE_MODES: readonly MovementType[] = [
  MovementType.Walk,
  MovementType.Run,
  MovementType.Sprint,
  MovementType.Jump,
];

/**
 * The budgets a draft can be declared with. Evading is its own kind of
 * movement. Orders that cannot share a move have none.
 */
function draftModes(
  state: IMovementIntentState,
  unit: IUnitGameState | undefined,
  plottingRoute: boolean | undefined,
): readonly MovementType[] {
  if (draftRefusal(state, unit)) return [];
  if (draftsPosture(state, 'EVADE')) return [MovementType.Evade];
  if (draftsPosture(state, 'CAREFUL_STAND')) return [MovementType.Walk];
  if (state.items.some((item) => item.kind === 'locomotion')) {
    return CANDIDATE_MODES;
  }
  // Where the unit is, the drop out of hull down is free. Any other drop or
  // hull down is a walk or a run, by the MP of the turn.
  if (draftsPosture(state, 'GO_PRONE') && unit?.hullDown) {
    return [MovementType.Stationary];
  }
  if (!plottingRoute && inPlacePostureDraft(state)) {
    return [MovementType.Walk, MovementType.Run];
  }
  return CANDIDATE_MODES;
}

/** The drop or hull down a draft orders where the unit is, if any. */
function inPlacePostureDraft(
  state: IMovementIntentState,
): 'goProne' | 'hullDown' | undefined {
  if (
    hasGroundMovementInIntent(state) ||
    hasStandUpPostureInLedger(state) ||
    draftRefusal(state, undefined)
  ) {
    return undefined;
  }
  if (draftsPosture(state, 'GO_PRONE')) return 'goProne';
  return draftsPosture(state, 'HULL_DOWN') ? 'hullDown' : undefined;
}

/**
 * Context needed to project the Movement Budgets from `movement-system`. The
 * `capability` is the runtime (damage-adjusted) `IMovementCapability` from
 * `interactiveSession.getMovementCapability(unitId)`; heat + TSM feed the
 * heat-penalty / TSM-bonus rules already encoded in `getMaxMP`.
 */
export interface IBudgetProjectionContext {
  readonly capability: IMovementCapability;
  readonly currentHeat: number;
  readonly movementHeatProfile?: MovementHeatProfile;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly unit?: IUnitGameState;
  readonly session?: IGameSession | null;
  readonly unitId?: string | null;
  readonly hasJustStood?: boolean;
  /** Budgets for the next waypoint, not for locking the draft in. */
  readonly plottingRoute?: boolean;
}

const STANDING_FALLBACK_UNIT = {
  prone: false,
  hullDown: false,
};

function hasStandUpPostureInLedger(state: IMovementIntentState): boolean {
  return state.items.some(
    (item) =>
      item.kind === 'posture' &&
      (item.action === 'STAND_UP' || item.action === 'CAREFUL_STAND'),
  );
}

/**
 * The unit leaves its starting state: a routed path or a drafted same-hex
 * turn. Either one stands a prone unit (or exits hull-down) first, and Lock
 * In must check it.
 */
function hasGroundMovementInIntent(state: IMovementIntentState): boolean {
  return state.items.some((item) => item.kind === 'locomotion');
}

function resolveBudgetProjectionFacts(context: IBudgetProjectionContext): {
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly resolvedUnit: IUnitGameState | undefined;
  readonly hasJustStood: boolean;
} {
  const resolvedUnitId = context.unitId ?? context.unit?.id ?? null;
  const resolvedUnit =
    context.unit ??
    (context.session && resolvedUnitId
      ? context.session.currentState.units[resolvedUnitId]
      : undefined);
  const hasJustStood =
    context.session && resolvedUnitId !== null
      ? hasPendingStandaloneStandUp(context.session, resolvedUnitId)
      : context.hasJustStood === true;
  const environmentalConditions =
    context.environmentalConditions ??
    context.session?.config.environmentalConditions;
  return { environmentalConditions, resolvedUnit, hasJustStood };
}

function buildBudgetOption(input: {
  readonly mode: MovementType;
  readonly budgetMp: number;
  readonly ledgerMp: number;
  readonly jumpHexes: number;
  /** The gait the move's heat is charged at. */
  readonly heatMode: MovementType;
  /** Heat of the try to get up this option starts with. */
  readonly standingHeat: number;
  readonly movementHeatProfile: MovementHeatProfile | undefined;
  readonly partialWingJumpBonus: number | undefined;
  readonly atmosphere: IEnvironmentalConditions['atmosphere'] | undefined;
}): IBudgetOption {
  const { mode, budgetMp, ledgerMp, jumpHexes, movementHeatProfile } = input;
  return {
    mode,
    budgetMp,
    ledgerMp,
    affordable: ledgerMp <= budgetMp,
    heatGenerated:
      calculateMovementHeat(
        input.heatMode,
        mode === MovementType.Jump ? jumpHexes : 0,
        {
          movementHeatProfile,
          partialWingJumpBonus: input.partialWingJumpBonus,
          atmosphere: input.atmosphere,
        },
      ) + input.standingHeat,
    attackerToHitModifier: calculateAttackerMovementModifier(mode),
  };
}

export function selectBudgetOptions(
  state: IMovementIntentState,
  context: IBudgetProjectionContext,
): readonly IBudgetOption[] {
  const heatPenalty = getHeatMovementPenalty(context.currentHeat);
  const jumpHexes = composedJumpHexes(
    state.items.find(
      (item): item is LocomotionItem => item.kind === 'locomotion',
    ),
  );
  const { environmentalConditions, resolvedUnit, hasJustStood } =
    resolveBudgetProjectionFacts(context);
  const stays = staysDown(state, resolvedUnit);
  const standUpInLedger = hasStandUpPostureInLedger(state);
  const hasLocomotion = hasGroundMovementInIntent(state);
  // A Jump turns free and declares no hexes, so a drafted same-hex turn is a
  // ground move only (the engine would accept it as a free Jump turn).
  const sameHexTurnDrafted = selectSameHexTurn(state) !== undefined;
  // A draft that ends prone never gets a hull-down unit up first.
  const goesProne = draftsPosture(state, 'GO_PRONE');
  const orderUnit = resolvedUnit && moverBeforeProne(resolvedUnit, goesProne);
  const accountingUnit = orderUnit ?? STANDING_FALLBACK_UNIT;
  const effectiveCapability = resolvedUnit
    ? (resolveMovementCapabilityWithUnitLegProfile(
        resolvedUnit,
        context.capability,
      ) ?? context.capability)
    : context.capability;

  const { capability } = context;
  // Evading after a careful stand is still one (MoveStep.java:3188-3189).
  const carefulStand =
    draftsPosture(state, 'CAREFUL_STAND') &&
    isCarefulStand(effectiveCapability, 'careful');
  const hasBackwardLeg = state.items.some(
    (item) =>
      item.kind === 'locomotion' && item.legs.some((leg) => leg.backward),
  );
  // Leaving no hex is never a backward move, so toggling Walk Backwards does
  // not strip an in-place posture's budget (e.g. Go Prone -> Stationary).
  const goesBackward =
    hasBackwardLeg ||
    ((hasLocomotion || context.plottingRoute === true) &&
      capability.backward === true);
  const options: IBudgetOption[] = [];
  for (const mode of draftModes(state, resolvedUnit, context.plottingRoute)) {
    if (goesBackward && !mayMoveBackward(capability, mode)) continue;
    // A unit that stays down turns at a walk or a run, or evades.
    if (
      stays &&
      mode !== MovementType.Walk &&
      mode !== MovementType.Run &&
      mode !== MovementType.Evade
    ) {
      continue;
    }
    if (
      mode === MovementType.Sprint &&
      sprintBlockedReason(
        effectiveCapability,
        context.session?.config.optionalRules,
        hasJustStood && !accountingUnit.prone,
      )
    ) {
      continue;
    }
    if (resolvedUnit && movingOnRefusal(resolvedUnit, mode)) continue;
    // A posture draft has no route for the commit check to refuse.
    if (
      resolvedUnit &&
      selectLedgerTotalMpForMode(state, mode) > 0 &&
      destroyedGyroBlockedReason(
        resolvedUnit,
        movementModeForPath(mode, effectiveCapability),
        context.session?.config.optionalRules,
      )
    ) {
      continue;
    }
    if (
      mode === MovementType.Evade &&
      (effectiveCapability.evadeBarred ||
        (resolvedUnit?.prone &&
          proneTurnRefusal(
            resolvedUnit,
            effectiveCapability,
            context.session?.config.optionalRules,
            0,
            true,
          )))
    ) {
      continue;
    }
    const budgetMp = getEnvironmentalMaxMP(
      effectiveCapability,
      mode,
      heatPenalty,
      environmentalConditions,
    );
    const accounting = resolveStandingPostureAccounting({
      unit: accountingUnit,
      capability: effectiveCapability,
      movementType: mode,
      hasJustStood,
    });
    if (mode === MovementType.Jump) {
      if (
        effectiveCapability.jumpMP <= 0 ||
        budgetMp <= 0 ||
        standUpInLedger ||
        sameHexTurnDrafted ||
        draftsPosture(state, 'HULL_DOWN') ||
        goesProne ||
        jumpPostureBlockedReason(accountingUnit, accounting.stoodEarlierInPhase)
      ) {
        continue;
      }
    }
    const implicitStandingCost =
      !stays &&
      !standUpInLedger &&
      (accounting.stoodEarlierInPhase || hasLocomotion)
        ? accounting.standingCost
        : 0;
    const ledgerMp =
      selectLedgerTotalMpForMode(state, mode) +
      implicitStandingCost +
      (resolvedUnit ? mpSpentBeforeFall(resolvedUnit) : 0);
    // A drop or hull down in place has the one gait its MP gives it. A route
    // still to be plotted may take any.
    if (
      resolvedUnit &&
      !context.plottingRoute &&
      inPlacePostureDraft(state) &&
      (mode === MovementType.Walk || mode === MovementType.Run) &&
      mode !==
        inPlacePostureGait(
          resolvedUnit,
          effectiveCapability,
          ledgerMp,
          environmentalConditions,
        )
    ) {
      continue;
    }
    options.push(
      buildBudgetOption({
        mode,
        budgetMp,
        ledgerMp,
        jumpHexes,
        heatMode: carefulStand ? MovementType.Walk : mode,
        standingHeat:
          !stays &&
          orderUnit &&
          (standUpInLedger || hasLocomotion) &&
          getsUpForOrder(orderUnit, mode)
            ? standUpHeatCost(orderUnit)
            : 0,
        movementHeatProfile: context.movementHeatProfile,
        partialWingJumpBonus: effectiveCapability.partialWingJumpBonus,
        atmosphere: environmentalConditions?.atmosphere,
      }),
    );
  }
  return options;
}

/** Where the composed route is checked: the grid the map routes on. */
export interface IComposedRouteCheckContext {
  readonly grid: IHexGrid;
  readonly optionalRules?: readonly string[];
}

/**
 * `selectBudgetOptions`, with each budget checked against the composed route
 * as Lock In will commit it. Legs carry no mode, so a route plotted under one
 * mode (a jump over obstacles) can fit another mode's MP and still be
 * rejected; each mode's declaration (`plannedMovementDeclaration`) therefore
 * goes through the engine's own commit check (`validateCommittedMovement`,
 * called as `applyInteractiveSessionMovement` calls it). A budget Lock In
 * rejects is not affordable, and an accepted budget reports Lock In's heat.
 * A drop or hull down in place is checked by the battle's own answer. Other
 * posture-only compositions, and callers without a grid, keep the ledger
 * projection unchanged.
 */
export function selectRouteCheckedBudgetOptions(
  state: IMovementIntentState,
  context: IBudgetProjectionContext,
  routeCheck: IComposedRouteCheckContext | null,
): readonly IBudgetOption[] {
  const options = selectBudgetOptions(state, context);
  const posture = inPlacePostureDraft(state);
  if (routeCheck && posture && !context.plottingRoute) {
    return checkPostureBudgets(options, context, routeCheck.grid, posture);
  }
  if (!routeCheck || !hasGroundMovementInIntent(state)) return options;
  const { environmentalConditions, resolvedUnit, hasJustStood } =
    resolveBudgetProjectionFacts(context);
  if (!resolvedUnit) return options;
  const optionalRules =
    routeCheck.optionalRules ?? context.session?.config.optionalRules;
  // Legs that mix directions are checked as the unit really stands; a draft
  // all one way is checked as it was planned (see `draftFacing`).
  const geared = isGearedDraft(state);
  const unit =
    geared && state.backward ? backwardMover(resolvedUnit) : resolvedUnit;
  const capability = geared
    ? { ...context.capability, backward: undefined, backwardLevels: undefined }
    : context.capability;

  return options.map((option) => {
    if (!option.affordable) return option;
    const declaration = geared
      ? intentToMovementDeclaration(
          state,
          option.mode,
          unit.position,
          draftFacing(state, resolvedUnit.facing),
          resolvedUnit,
        )
      : plannedMovementDeclaration(
          state,
          option.mode,
          unit.position,
          unit.facing,
          resolvedUnit,
        );
    if (!declaration) return option;
    const lockIn = validateCommittedMovement({
      grid: routeCheck.grid,
      unit,
      to: declaration.destination,
      facing: declaration.facing,
      movementType: declaration.movementType,
      capability,
      path: declaration.path,
      backward: declaration.backward,
      backwardHexes: declaration.backwardHexes,
      stayProne: declaration.stayProne,
      standUpMode: declaration.standUpMode,
      hullDownEntryAttempt: declaration.hullDownEntryAttempt,
      goProneAttempt: declaration.goProneAttempt,
      hasJustStood,
      environmentalConditions,
      optionalRules,
    });
    if (!lockIn.valid) return { ...option, affordable: false };

    // A bent route uses allowance for each leg, while the committed jump
    // is priced from takeoff to landing. Retain the route cap and surface
    // the actual movement charge when the two differ.
    const separateLanding =
      option.mode === MovementType.Jump &&
      lockIn.mpCost !==
        composedJumpHexes(
          state.items.find((item) => item.kind === 'locomotion'),
        );
    const forecast = context.session?.currentState.units[resolvedUnit.id]
      ? forecastAcceptedMove({
          session: context.session,
          unit,
          grid: routeCheck.grid,
          capability,
          movementType: declaration.movementType,
          to: declaration.destination,
          facing: declaration.facing,
          stayProne: declaration.stayProne,
          standUpMode: declaration.standUpMode,
          goProneAttempt: declaration.goProneAttempt,
          validated: lockIn,
        })
      : { heatGenerated: lockIn.heatGenerated };
    if ('blockedReason' in forecast) return { ...option, affordable: false };
    return {
      ...option,
      ...forecast,
      ...(separateLanding ? { jumpLandingMp: lockIn.mpCost } : {}),
    };
  });
}

/** A budget is affordable only if the battle records the order with its mode. */
function checkPostureBudgets(
  options: readonly IBudgetOption[],
  context: IBudgetProjectionContext,
  grid: IHexGrid,
  order: 'goProne' | 'hullDown',
): readonly IBudgetOption[] {
  const { session, capability } = context;
  const unitId = context.unitId ?? context.unit?.id;
  if (!session || !unitId) return options;
  return options.map((option) => {
    if (!option.affordable) return option;
    const answer = postureInPlaceAnswer({
      session,
      grid,
      unitId,
      capability,
      order,
      movementType: option.mode,
    });
    return answer.movementType === option.mode
      ? option
      : { ...option, affordable: false };
  });
}

export function selectRouteCheckedAffordableBudgets(
  state: IMovementIntentState,
  context: IBudgetProjectionContext,
  routeCheck: IComposedRouteCheckContext | null,
): readonly IBudgetOption[] {
  return selectRouteCheckedBudgetOptions(state, context, routeCheck).filter(
    (budget) => budget.affordable,
  );
}
