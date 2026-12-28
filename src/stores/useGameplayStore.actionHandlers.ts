import type { InteractiveSession } from '@/engine/GameEngine';
import type {
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

// Benign module cycle (same shape as useGameplayStore.helpers): the
// attackIntent module never touches this file during module evaluation.
import { focusTargetReducer } from '@/lib/battle-session/planning/attackIntent';
import {
  Facing,
  GamePhase,
  GameSide,
  IGameSession,
  IGameplayUIState,
  type IHexCoordinate,
  MovementType,
  type IAttackIntentState,
  type MovementEnhancementActivationKind,
  type IUnitOrderChoice,
  type UnitOrder,
} from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { chooseC3Network } from '@/utils/gameplay/c3Network/order';
import { isComputerPlayed } from '@/utils/gameplay/computerPlayed';
import { defaultD6Roller } from '@/utils/gameplay/diceTypes';
import { ejectionEvents } from '@/utils/gameplay/ejection';
import { orderEquipmentSwitch } from '@/utils/gameplay/equipmentSwitch';
import { getTwistedFacing } from '@/utils/gameplay/firingArc';
import {
  advancePhase,
  appendEvent,
  attemptStandUp,
  activateMovementEnhancement,
  canAdvancePhase,
  declareMovement,
  endGame,
  goProne,
  lockMovement,
  requestSpot,
  replayToSequence,
  rollInitiative,
  lockAttack,
  torsoTwist,
} from '@/utils/gameplay/gameSession';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { isSupportedPhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { spotRefusal } from '@/utils/gameplay/spotRefusal';
import {
  orderedStealthArmorOn,
  orderStealthArmor,
} from '@/utils/gameplay/stealthArmorSwitch';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { giveUnitOrder, mayGiveUnitOrder } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';
import { mayOrderWeaponJamCleared } from '@/utils/gameplay/vehicleWeaponJam';
import { logger } from '@/utils/logger';

import { InteractivePhase } from './useGameplayStore.helpers';
import {
  allowAttackIntentInPhase,
  allowMovementIntentInPhase,
} from './useGameplayStore.phaseGuard';
import { usePhysicalAttackPlanStore } from './useGameplayStore.physicalAttackPlan';

export interface IGameplayActionPayload extends IUnitOrderChoice {
  readonly firstMover?: GameSide;
  readonly direction?: 'left' | 'right';
  readonly secondaryFacing?: Facing;
  readonly unitId?: string;
  readonly targetUnitId?: string;
  readonly attackType?: PhysicalAttackType;
  readonly limb?: PhysicalOrderLimb;
  readonly weaponId?: string;
  readonly on?: boolean;
  readonly order?: UnitOrder;
  readonly peerId?: string | null;
  readonly hex?: IHexCoordinate | null;
}

interface GameplayActionContext {
  readonly actionId: string;
  readonly session: IGameSession;
  readonly ui: IGameplayUIState;
  readonly set: SetGameplayActionState;
  readonly interactiveSession?: InteractiveSession | null;
  readonly payload?: IGameplayActionPayload;
  readonly phase: GamePhase;
  readonly selectedUnitId: string | null;
  readonly selectedUnit:
    | IGameSession['currentState']['units'][string]
    | undefined;
}

interface GameplayActionState {
  session: IGameSession | null;
  ui: IGameplayUIState;
  attackIntent: IAttackIntentState;
  interactivePhase: InteractivePhase;
}

type SetGameplayActionState = {
  (partial: Partial<GameplayActionState>): void;
  (fn: (state: GameplayActionState) => Partial<GameplayActionState>): void;
};

type GameplayActionHandler = (context: GameplayActionContext) => void;

const GAMEPLAY_ACTION_HANDLERS: Readonly<
  Record<string, GameplayActionHandler>
> = {
  eject: handleEjectAction,
  stand: handleStandAction,
  'go-prone': handleGoProneAction,
  'activate-masc': handleActivateMovementEnhancementAction,
  'activate-supercharger': handleActivateMovementEnhancementAction,
  'facing-right': handleFacingAction,
  'facing-left': handleFacingAction,
  'torso-twist': handleTorsoTwistAction,
  'clear-turret-jam': handleClearTurretJamAction,
  'clear-weapon-jam': handleClearWeaponJamAction,
  'switch-stealth-armor': handleSwitchStealthArmorAction,
  'switch-equipment': handleSwitchEquipmentAction,
  'unit-order': handleUnitOrderAction,
  'choose-c3-network': handleChooseC3Network,
  'choose-arrival-hex': handleChooseArrivalHex,
  'request-spot': handleRequestSpotAction,
  'begin-round': handleBeginRoundAction,
  'choose-order': handleTurnChoice,
  'pass-activation': handleTurnChoice,
  continue: handleContinueAction,
  lock: handleLockAction,
  undo: handleUndoAction,
  skip: handleSkipAction,
  clear: handleClearAction,
  'next-turn': handleNextTurnAction,
  concede: handleConcedeAction,
  'physical-attack': handlePhysicalAttackAction,
  'vibro-claw-attack': handleVibroClawAttackAction,
  'composer-focus-target': handleComposerFocusTargetAction,
};

/**
 * Single Attack Authority routing (attack-phase-intent-composer, D9):
 * the dock/menu declare command commits this action while the composer
 * is active — the result is a composer WORKING-TARGET focus, never a
 * declaration (spec scenario `Context menu routes into the composer`).
 */
function handleComposerFocusTargetAction(context: GameplayActionContext): void {
  const targetUnitId = context.payload?.targetUnitId;
  if (!targetUnitId) return;
  context.set((state) => ({
    attackIntent: focusTargetReducer(state.attackIntent, targetUnitId),
  }));
}

export function handleActionLogic(
  actionId: string,
  session: IGameSession | null,
  ui: IGameplayUIState,
  set: SetGameplayActionState,
  interactiveSession?: InteractiveSession | null,
  payload?: IGameplayActionPayload,
): void {
  if (!session) return;

  const selectedUnitId = payload?.unitId ?? ui.selectedUnitId;
  const handler = GAMEPLAY_ACTION_HANDLERS[actionId];
  if (!handler) {
    logger.warn('Unknown action:', actionId);
    return;
  }

  handler({
    actionId,
    session,
    ui,
    set,
    interactiveSession,
    payload,
    phase: session.currentState.phase,
    selectedUnitId,
    selectedUnit: selectedUnitId
      ? session.currentState.units[selectedUnitId]
      : undefined,
  });
}

function handleEjectAction(context: GameplayActionContext): void {
  const { session, selectedUnitId, interactiveSession } = context;
  if (!selectedUnitId) return;

  if (interactiveSession) {
    interactiveSession.ejectUnit(selectedUnitId);
    clearSelectedUnit(context, interactiveSession.getSession());
    return;
  }

  clearSelectedUnit(
    context,
    ejectionEvents(session, selectedUnitId, {
      reason: 'player_declared',
    }).reduce(appendEvent, session),
  );
}

function handleStandAction(context: GameplayActionContext): void {
  const { session, selectedUnitId, interactiveSession } = context;
  if (!selectedUnitId) return;
  if (!allowMovementIntentInPhase(context.phase)) return;

  if (interactiveSession) {
    interactiveSession.attemptStandUp(selectedUnitId);
    clearSelectedUnit(context, interactiveSession.getSession());
    return;
  }

  clearSelectedUnit(context, attemptStandUp(session, selectedUnitId));
}

function handleGoProneAction(context: GameplayActionContext): void {
  const { session, selectedUnitId, interactiveSession } = context;
  if (!selectedUnitId) return;
  if (!allowMovementIntentInPhase(context.phase)) return;

  if (interactiveSession) {
    interactiveSession.goProne(selectedUnitId);
    clearSelectedUnit(context, interactiveSession.getSession());
    return;
  }

  clearSelectedUnit(context, goProne(session, selectedUnitId));
}

function handleActivateMovementEnhancementAction(
  context: GameplayActionContext,
): void {
  const { session, selectedUnitId, interactiveSession } = context;
  if (!selectedUnitId) return;
  if (!allowMovementIntentInPhase(context.phase)) return;

  const enhancement: MovementEnhancementActivationKind =
    context.actionId === 'activate-masc' ? 'MASC' : 'Supercharger';
  if (interactiveSession) {
    interactiveSession.activateMovementEnhancement(selectedUnitId, enhancement);
    setSessionFromInteractive(context);
    return;
  }

  context.set({
    session: activateMovementEnhancement(session, selectedUnitId, enhancement),
  });
}

function handleFacingAction(context: GameplayActionContext): void {
  const { session, selectedUnitId, selectedUnit, interactiveSession } = context;
  if (!selectedUnitId || !selectedUnit) return;
  if (!allowMovementIntentInPhase(context.phase)) return;

  const facing = rotateFacing(
    selectedUnit.facing,
    context.actionId === 'facing-right' ? 1 : -1,
  );
  if (interactiveSession) {
    interactiveSession.applyMovement(
      selectedUnitId,
      selectedUnit.position,
      facing,
      MovementType.Walk,
      [selectedUnit.position],
    );
    setSessionFromInteractive(context);
    return;
  }

  const moved = declareMovement(
    session,
    selectedUnitId,
    selectedUnit.position,
    selectedUnit.position,
    facing,
    MovementType.Walk,
    1,
    1,
    [selectedUnit.position],
  );
  context.set({ session: lockMovement(moved, selectedUnitId) });
}

function handleTorsoTwistAction(context: GameplayActionContext): void {
  const { session, selectedUnitId, selectedUnit, interactiveSession, payload } =
    context;
  if (!selectedUnitId || !selectedUnit) return;
  if (!allowAttackIntentInPhase(context.phase)) return;

  const secondaryFacing =
    payload?.secondaryFacing ??
    getTwistedFacing(
      selectedUnit.facing,
      payload?.direction === 'right' ? 'right' : 'left',
    );
  if (interactiveSession) {
    interactiveSession.torsoTwist(selectedUnitId, secondaryFacing);
    setSessionFromInteractive(context);
    return;
  }

  context.set({
    session: torsoTwist(session, selectedUnitId, secondaryFacing),
  });
}

function handleClearTurretJamAction(context: GameplayActionContext): void {
  const { session, interactiveSession } = context;
  const unitId = getActivePhaseUnitId(session);
  if (!unitId || !mayOrderTurretJamCleared(session, unitId)) return;
  if (interactiveSession) {
    interactiveSession.clearTurretJam(unitId);
    setSessionFromInteractive(context);
    return;
  }
  context.set({ session: lockAttack(session, unitId, true) });
}

function handleSwitchStealthArmorAction(context: GameplayActionContext): void {
  const { session, interactiveSession } = context;
  const unitId = getActivePhaseUnitId(session);
  if (!unitId) return;
  const on = !orderedStealthArmorOn(session.currentState.units[unitId]);
  if (interactiveSession) {
    interactiveSession.switchStealthArmor(unitId, on);
    setSessionFromInteractive(context);
    return;
  }
  context.set({ session: orderStealthArmor(session, unitId, on) });
}

/** Not an activation: the unit named need not be the one that acts. */
function handleChooseC3Network(context: GameplayActionContext): void {
  const { session, interactiveSession: host, payload } = context;
  const unitId = payload?.unitId;
  const peerId = payload?.peerId;
  if (!unitId || peerId === undefined) return;
  if (!host) {
    context.set({ session: chooseC3Network(session, unitId, peerId) });
    return;
  }
  host.chooseC3Network(unitId, peerId);
  setSessionFromInteractive(context);
}

function handleChooseArrivalHex(context: GameplayActionContext): void {
  const { interactiveSession: host, payload } = context;
  if (!host || !payload?.unitId || payload.hex === undefined) return;
  host.chooseArrivalHex(payload.unitId, payload.hex);
  setSessionFromInteractive(context);
}

function handleUnitOrderAction(context: GameplayActionContext): void {
  const { session, interactiveSession: host, payload } = context;
  const unitId = getActivePhaseUnitId(session);
  const { order, troopers, charge } = payload ?? {};
  const choice = { troopers, charge };
  if (!unitId || !order || !mayGiveUnitOrder(session, unitId, order, choice))
    return;
  if (!host) {
    // A flying shutdown rolls for its forced landing, so it needs dice.
    const dice = {
      d6Roller: defaultD6Roller,
      grid: createRecoveredGridFromSession(session),
    };
    context.set({
      session: giveUnitOrder(session, unitId, order, dice, choice),
    });
    return;
  }
  host.giveUnitOrder(unitId, order, choice);
  setSessionFromInteractive(context);
  if (getActivePhaseUnitId(host.getSession()) === unitId) return;
  // The order ended the unit's activation.
  clearSelectedUnit(context, host.getSession());
  context.set({ interactivePhase: InteractivePhase.SelectUnit });
}

function handleSwitchEquipmentAction(context: GameplayActionContext): void {
  const { session, interactiveSession, payload } = context;
  const unitId = getActivePhaseUnitId(session);
  const { on, weaponId } = payload ?? {};
  if (!unitId || typeof on !== 'boolean') return;
  const gun = typeof weaponId === 'string' ? weaponId : undefined;
  if (interactiveSession) {
    interactiveSession.switchEquipment(unitId, on, gun);
    setSessionFromInteractive(context);
    return;
  }
  context.set({ session: orderEquipmentSwitch(session, unitId, on, gun) });
}

function handleClearWeaponJamAction(context: GameplayActionContext): void {
  const { session, interactiveSession, payload } = context;
  const unitId = getActivePhaseUnitId(session);
  const weaponId = payload?.weaponId;
  if (
    !unitId ||
    typeof weaponId !== 'string' ||
    !mayOrderWeaponJamCleared(session, unitId, weaponId)
  )
    return;
  if (interactiveSession) {
    interactiveSession.clearWeaponJam(unitId, weaponId);
    setSessionFromInteractive(context);
    return;
  }
  context.set({ session: lockAttack(session, unitId, false, weaponId) });
}

function handleRequestSpotAction(context: GameplayActionContext): void {
  const { session, ui, phase, selectedUnitId, payload, interactiveSession } =
    context;
  if (phase !== GamePhase.WeaponAttack) return;

  const unitId = selectedUnitId;
  const targetId = payload?.targetUnitId ?? ui.targetUnitId;
  const grid = interactiveSession?.getGrid();
  if (!unitId || !targetId || spotRefusal(session, unitId, targetId, grid))
    return;

  if (interactiveSession) {
    interactiveSession.requestSpot(unitId, targetId);
    setSessionFromInteractive(context);
    return;
  }

  context.set({ session: requestSpot(session, unitId, targetId) });
}

function handlePhysicalAttackAction(context: GameplayActionContext): void {
  const { phase, payload, selectedUnitId, ui } = context;
  if (phase !== GamePhase.PhysicalAttack || !selectedUnitId) return;
  if (!isSupportedPhysicalAttackType(payload?.attackType)) return;

  const targetUnitId = payload?.targetUnitId ?? ui.targetUnitId;
  if (!targetUnitId) return;

  usePhysicalAttackPlanStore
    .getState()
    .stagePhysicalAttackCommand(
      targetUnitId,
      payload.attackType,
      payload.limb ?? null,
    );
  context.set((state) => ({
    ui: { ...state.ui, targetUnitId },
  }));
}

/**
 * Per `wire-vibroclaw-attack-dispatch`: route the dock's Vibro-Claw command
 * into the interactive session's declaration path. Legality (squad
 * attacker, claws, adjacency, supported target) lives in the engine
 * dispatch — this handler only supplies the ids and adopts the resulting
 * session. Rejections log the typed reason; no state changes on reject.
 */
function handleVibroClawAttackAction(context: GameplayActionContext): void {
  const { phase, payload, selectedUnitId, ui, interactiveSession } = context;
  if (phase !== GamePhase.PhysicalAttack || !selectedUnitId) return;
  if (!interactiveSession) return;

  const targetUnitId = payload?.targetUnitId ?? ui.targetUnitId;
  if (!targetUnitId) return;

  const result = interactiveSession.declareVibroClawAttack(
    selectedUnitId,
    targetUnitId,
  );
  if (!result.ok) {
    logger.warn('Vibro-claw attack rejected:', result.reason);
    return;
  }
  setSessionFromInteractive(context);
}

function handleContinueAction(context: GameplayActionContext): void {
  const { session, phase, interactiveSession } = context;
  if (phase !== GamePhase.Heat || !canAdvancePhase(session)) return;

  if (interactiveSession) {
    interactiveSession.advancePhase();
    setSessionFromInteractive(context);
    return;
  }

  context.set({ session: advancePhase(session) });
}

function handleTurnChoice(context: GameplayActionContext): void {
  const { interactiveSession: host, payload } = context;
  if (!host) return;
  const current = host.getSession();
  if (context.actionId === 'choose-order') {
    // Only a battle with sequenced turns lets the winner choose the order.
    if (
      !current.currentState.sequencedTurns ||
      pendingInitiativeWinner(current) !== GameSide.Player ||
      !payload?.firstMover
    )
      return;
    host.advancePhase(payload.firstMover);
  } else {
    const id = getActivePhaseUnitId(current);
    if (
      !id ||
      payload?.unitId !== id ||
      current.currentState.units[id].side !== GameSide.Player ||
      isComputerPlayed(current, id)
    )
      return;
    host.passActivation(id);
  }
  clearSelectedUnit(context, host.getSession());
  context.set({ interactivePhase: InteractivePhase.SelectUnit });
}

function handleBeginRoundAction(context: GameplayActionContext): void {
  const { session, phase, interactiveSession } = context;
  if (phase !== GamePhase.Initiative) return;
  if (session.currentState.sequencedTurns) {
    if (!interactiveSession || pendingInitiativeWinner(session)) return;
  } else if (!canAdvancePhase(session)) return;

  if (interactiveSession) {
    interactiveSession.advancePhase();
    setSessionFromInteractive(context);
    context.set({ interactivePhase: InteractivePhase.SelectUnit });
    return;
  }

  context.set({ session: advancePhase(rollInitiative(session)) });
}

function handleLockAction(context: GameplayActionContext): void {
  const { session, ui, phase } = context;
  const unitId = ui.selectedUnitId;
  if (!unitId || phase !== GamePhase.Movement) return;
  // An aircraft cannot stand still: it takes flight orders or passes.
  if (isInFlight(session.currentState.units[unitId])) return;

  context.set({ session: lockMovement(session, unitId) });
}

function handleUndoAction(context: GameplayActionContext): void {
  const { session } = context;
  if (session.events.length <= 1) return;

  const previousSequence = session.events.length - 2;
  context.set({
    session: {
      ...session,
      events: session.events.slice(0, -1),
      currentState: replayToSequence(session, previousSequence),
      updatedAt: new Date().toISOString(),
    },
  });
}

function handleSkipAction(context: GameplayActionContext): void {
  const { session, interactiveSession } = context;
  if (!canAdvancePhase(session)) return;

  if (interactiveSession) {
    // The guarded advance: locks stragglers, resolves attacks, queues and
    // drains PSRs, runs morale, and honours the End-phase game-over guard.
    interactiveSession.advancePhase();
    syncStoreAfterInteractiveAdvance(context, interactiveSession);
    return;
  }

  // The only raw advance left: a store session with no InteractiveSession
  // behind it (store-only demo and test sessions). A live game always has one.
  context.set({ session: advancePhase(session) });
}

function handleClearAction(context: GameplayActionContext): void {
  context.set((state) => ({
    ui: { ...state.ui, queuedWeaponIds: [] },
  }));
}

function handleNextTurnAction(context: GameplayActionContext): void {
  const { session, phase, interactiveSession } = context;
  if (phase !== GamePhase.End && phase !== GamePhase.Initiative) return;

  if (interactiveSession) {
    // End -> Initiative drains PSRs and honours the game-over guard (the
    // phase stays End once the game is over); Initiative -> Movement rolls
    // initiative.
    if (phase === GamePhase.End) interactiveSession.advancePhase();
    if (interactiveSession.getState().phase === GamePhase.Initiative) {
      interactiveSession.advancePhase();
    }
    syncStoreAfterInteractiveAdvance(context, interactiveSession);
    return;
  }

  // Raw path: same store-only case as `handleSkipAction`.
  const advancedSession =
    phase === GamePhase.End ? advancePhase(session) : session;
  const updatedSession = advancePhase(rollInitiative(advancedSession));
  context.set({ session: updatedSession });
}

function handleConcedeAction(context: GameplayActionContext): void {
  context.set({
    session: endGame(context.session, GameSide.Opponent, 'concede'),
  });
}

function clearSelectedUnit(
  context: GameplayActionContext,
  updatedSession: IGameSession,
): void {
  context.set((state) => ({
    session: updatedSession,
    ui: {
      ...state.ui,
      selectedUnitId: null,
      targetUnitId: null,
      queuedWeaponIds: [],
    },
  }));
}

function setSessionFromInteractive(context: GameplayActionContext): void {
  if (!context.interactiveSession) return;
  context.set({ session: context.interactiveSession.getSession() });
}

/** Same store sync `advanceInteractivePhaseLogic` does after an advance. */
function syncStoreAfterInteractiveAdvance(
  context: GameplayActionContext,
  interactiveSession: InteractiveSession,
): void {
  context.set({
    session: interactiveSession.getSession(),
    interactivePhase: interactiveSession.isGameOver()
      ? InteractivePhase.GameOver
      : InteractivePhase.SelectUnit,
  });
}

function rotateFacing(facing: Facing, delta: 1 | -1): Facing {
  const next = (facing + delta + 6) % 6;
  return next as Facing;
}
