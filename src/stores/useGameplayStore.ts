/**
 * Gameplay Store
 *
 * Zustand store for game session state management. The store body is
 * a thin composition layer that delegates to four sibling slice files:
 *
 *   - useGameplayStore.session.ts      — load/demo/setSession/spectator
 *   - useGameplayStore.interactions.ts — selectUnit/move/fire/click handlers
 *   - useGameplayStore.combatFlows.ts  — movement + attack plan helpers
 *   - useGameplayStore.helpers.ts      — phase advance / AI turn / skip
 *   - useGameplayStore.selectors.ts    — useSelectedUnit, useIsGameCompleted
 *
 * The split keeps each file under the per-file LOC budget while
 * leaving the public hook surface (`useGameplayStore`,
 * `InteractivePhase`, `useSelectedUnit`, `selectIsGameCompleted`,
 * `useIsGameCompleted`) unchanged.
 */

import { createContext, useContext } from 'react';
import {
  create,
  createStore,
  useStore,
  type StateCreator,
  type StoreApi,
} from 'zustand';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IStrafeOrder } from '@/engine/InteractiveSession.strafing';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';
import type { IBombOrder } from '@/utils/gameplay/bombAttack';
import type { IHexAttackOrder } from '@/utils/gameplay/hexAttack';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

import { recoverInteractiveSession } from '@/engine/InteractiveSession';
import { runSpectatorTurn } from '@/engine/spectatorTurn';
import {
  clearAttackIntentReducer,
  focusTargetReducer,
  INITIAL_ATTACK_INTENT_STATE,
  setAimedLocationReducer,
  setWeaponAimReducer,
  setWeaponCallReducer,
  setAssignmentModeReducer,
  setComposedTwistReducer,
  toggleWeaponAssignmentReducer,
  undoLastWeaponReducer,
} from '@/lib/battle-session/planning/attackIntent';
import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  intentToMovementDeclaration,
  lockInReducer,
  popWaypointReducer,
  removeIntentItemReducer,
  resetCompositionReducer,
  setBackwardReducer,
  setFinalFacingReducer,
} from '@/lib/battle-session/planning/movementIntent';
import {
  type IAttackPlan,
  type IPlannedMovement,
} from '@/lib/battle-session/planning/plannedOrders';
import {
  projectSelectedUnit,
  type ISelectedUnitProjection,
} from '@/lib/battle-session/planning/selectedUnit';
import {
  DEFAULT_UI_STATE,
  GamePhase,
  IGameSession,
  IGameplayUIState,
  IPilotSpaSummary,
  IWeaponStatus,
  MovementType,
  WeaponFireMode,
  type Facing,
  type IAttackIntentState,
  type IIntentItem,
  type IMovementIntentState,
  type PostureActionType,
  type StandUpMode,
} from '@/types/gameplay';
import { RECONNECT_GRACE_MS } from '@/types/multiplayer/Protocol';
import { shakeOffSwarmMove } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { logger } from '@/utils/logger';

import {
  clearAttackComposerState,
  commitComposedVolleyLogic,
  commitAntiMekOrderLogic,
  commitFireLogic,
  holdFireLogic,
} from './useGameplayStore.attackIntent';
import {
  clearAttackPlanLogic,
  clearPlannedMovementLogic,
  commitAttackLogic,
  commitFlightLogic,
  commitPlannedMovementLogic,
  enterHullDownActiveUnitLogic,
  getAttackPlanFor,
  goProneActiveUnitLogic,
  applyRuntimeMovementStateForSelectedUnitLogic,
  setAttackTargetLogic,
  setPlannedMovementLogic,
  setPlannedWeaponModeLogic,
  standActiveUnitLogic,
  togglePlannedWeaponLogic,
  usePhysicalAttackPlanStore,
} from './useGameplayStore.combatFlows';
import {
  advanceInteractivePhaseLogic,
  handleActionLogic,
  handleInteractiveTokenClickLogic,
  InteractivePhase,
  runAITurnLogic,
  skipPhaseLogic,
  type IGameplayActionPayload,
} from './useGameplayStore.helpers';
import {
  fireWeaponsLogic,
  handleInteractiveHexClickLogic,
  moveUnitLogic,
  selectAttackTargetLogic,
  selectUnitForMovementLogic,
  selectUnitLogic,
  selectWeaponLogic,
  setTargetLogic,
  toggleWeaponLogic,
} from './useGameplayStore.interactions';
import { withMirrorDiceNotice } from './useGameplayStore.mirrorDice';
import {
  selectIsGameCompleted,
  selectLocalMatchGraceRemainingMs,
  selectLocalMatchStatus,
} from './useGameplayStore.selectors';
import {
  loadSessionLogic,
  setInteractiveSessionLogic,
  setSpectatorModeLogic,
  type SpectatorMode,
} from './useGameplayStore.session';

export { InteractivePhase, selectIsGameCompleted };
export { selectLocalMatchGraceRemainingMs, selectLocalMatchStatus };
export type { SpectatorMode };

// =============================================================================
// Types
// =============================================================================

export type LocalMatchStatus =
  | 'live'
  | 'guestPending'
  | 'hostPending'
  | 'aborted';

interface GameplayState {
  session: IGameSession | null;
  interactiveSession: InteractiveSession | null;
  localMatchStatus: LocalMatchStatus;
  localMatchGraceDeadlineMs: number | null;
  localMatchGraceRemainingMs: number | null;
  reconnectGraceMs: number;
  interactivePhase: InteractivePhase;
  spectatorMode: SpectatorMode | null;
  validMovementHexes: readonly { q: number; r: number }[];
  validTargetIds: readonly string[];
  hitChance: number | null;
  ui: IGameplayUIState;
  isLoading: boolean;
  error: string | null;
  unitWeapons: Record<string, readonly IWeaponStatus[]>;
  maxArmor: Record<string, Record<string, number>>;
  maxStructure: Record<string, Record<string, number>>;
  pilotNames: Record<string, string>;
  heatSinks: Record<string, number>;
  /**
   * Per `add-interactive-combat-core-ui` § 8: projected SPA list per unit,
   * used by the action panel's "Special Pilot Abilities" section. Keyed by
   * unit id so the record-sheet display stays dumb — it just renders
   * whatever the store says. Empty array → renders the "No SPAs" empty
   * state. Missing key → treated the same as an empty array.
   */
  unitSpas: Record<string, readonly IPilotSpaSummary[]>;
  weaponModesByUnitId: Record<string, Readonly<Record<string, WeaponFireMode>>>;
  /**
   * Per `add-combat-phase-ui-flows`: in-progress movement the player is
   * building in the Movement phase. `null` until they pick a
   * destination + facing + type.
   */
  plannedMovement: IPlannedMovement | null;
  /**
   * Per `add-combat-phase-ui-flows`: in-progress attack plan the
   * player is building in the Attack phase. Always present (never
   * null) so multi-select works without nil-checks; the empty-attack
   * sentinel is `{ targetUnitId: null, selectedWeapons: [] }`.
   */
  attackPlan: IAttackPlan;
  /**
   * Per `add-what-if-to-hit-preview`: session-scoped UI toggle the
   * weapon-picker reads to decide whether to show the "Exp. Dmg /
   * stddev / Crit %" preview columns. Pure UI flag — flipping it
   * never appends a `AttackDeclared` event, mutates session state,
   * or clears the attack plan. Resets to `false` on `reset()` and
   * does NOT persist across page reloads (intentionally
   * session-scoped per the change's non-goals).
   */
  previewEnabled: boolean;
  /**
   * Per `tactical-movement-intent-composer` (design D5): the intent-first
   * movement composition the active player is building — Posture Actions plus
   * at most one waypointed Locomotion Path — plus the mode locked in at
   * Lock-In. Derived values (ledger total, budget options) are NOT stored;
   * selectors compute them from `movementIntent.items` + live unit state.
   */
  movementIntent: IMovementIntentState;
  /**
   * Per `attack-phase-intent-composer` (design D2/D6/D7): the intent-first
   * attack composition — focused working target, weapon→target assignments
   * in order (first assignment's target = primary), and the composed
   * torso-twist intent. Derived values (volley groups, forecast rows,
   * ledger totals) are NOT stored; selectors compute them live.
   */
  attackIntent: IAttackIntentState;
  /** The orders being drafted for an aircraft in flight; null until edited. */
  flightOrders: IAircraftOrders | null;
}

interface GameplayActions {
  loadSession: (sessionId: string) => Promise<void>;
  setSession: (session: IGameSession) => void;
  setInteractiveSession: (interactiveSession: InteractiveSession) => void;
  setSpectatorMode: (
    interactiveSession: InteractiveSession,
    spectatorMode: SpectatorMode,
  ) => void;
  setLocalMatchStatus: (
    status: LocalMatchStatus,
    options?: { graceMs?: number; nowMs?: number },
  ) => void;
  resetLocalMatchStatus: () => void;
  setLocalMatchGraceDeadline: (
    deadlineMs: number | null,
    nowMs?: number,
  ) => void;
  setLocalMatchGraceRemaining: (
    remainingMs: number | null,
    nowMs?: number,
  ) => void;
  selectUnit: (unitId: string | null) => void;
  setTarget: (unitId: string | null) => void;
  handleAction: (actionId: string, payload?: IGameplayActionPayload) => void;
  toggleWeapon: (weaponId: string) => void;
  clearError: () => void;
  reset: () => void;
  clearComposerState: () => void;
  selectUnitForMovement: (unitId: string) => void;
  moveUnit: (unitId: string, targetHex: { q: number; r: number }) => void;
  selectWeapon: (weaponId: string) => void;
  selectAttackTarget: (unitId: string) => void;
  fireWeapons: () => void;
  runAITurn: (unitId?: string) => void;
  advanceInteractivePhase: () => void;
  handleInteractiveHexClick: (hex: { q: number; r: number }) => void;
  handleInteractiveTokenClick: (unitId: string) => void;
  skipPhase: () => void;
  checkGameOver: () => boolean;
  /**
   * Plays one AI-vs-AI spectator turn on the live session and syncs
   * `session` when play continues. `continued` is false when the game is
   * over or there is no live session.
   */
  stepSpectatorTurn: () => { continued: boolean };
  /**
   * Per `add-combat-phase-ui-flows`: Movement-phase planning actions.
   * `setPlannedMovement` replaces the in-progress plan (used by both
   * hex picker and facing picker so each can update the plan
   * incrementally). `clearPlannedMovement` resets it to `null` (called
   * when the type switcher changes types or the player picks a new
   * destination). `commitPlannedMovement` emits a `MovementDeclared`
   * event via `interactiveSession.applyMovement` and clears the plan.
   */
  setPlannedMovement: (plan: IPlannedMovement) => void;
  clearPlannedMovement: () => void;
  commitPlannedMovement: () => void;
  /** Commit a zero-hex stand-up movement for the selected prone unit. */
  standActiveUnit: (standUpMode?: StandUpMode) => void;
  /** Commit a zero-hex hull-down entry movement for the selected standing unit. */
  enterHullDownActiveUnit: () => void;
  /** Commit a zero-hex go-prone movement for the selected hull-down unit. */
  goProneActiveUnit: () => void;
  /** Commit a replayable conversion or infantry mount-state update. */
  applyRuntimeMovementState: (
    patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
  ) => void;
  /**
   * Per `add-combat-phase-ui-flows`: Attack-phase planning actions.
   * `setAttackTarget` sets the target id when an enemy token is
   * clicked. `togglePlannedWeapon` flips a weapon id in the
   * `selectedWeapons` queue. `clearAttackPlan` resets target +
   * weapons. `commitAttack` emits an `AttackDeclared` event via
   * `interactiveSession.applyAttack` and clears the plan.
   */
  setAttackTarget: (unitId: string | null) => void;
  togglePlannedWeapon: (weaponId: string) => void;
  setPlannedWeaponMode: (weaponId: string, mode: WeaponFireMode) => void;
  clearAttackPlan: () => void;
  commitAttack: () => void;
  /**
   * Per `add-attack-phase-ui` task 1.3: returns the current attack
   * plan scoped to the passed `attackerId`. Returns `null` when the
   * active attacker (the store's selected unit) isn't the requested
   * attacker — callers use this to avoid rendering another unit's
   * target lock/weapon selection on a sibling panel.
   */
  getAttackPlan: (attackerId: string) => IAttackPlan | null;
  /**
   * Per `add-what-if-to-hit-preview` § 8: flip the "Preview Damage"
   * toggle. The weapon-picker subscribes to `previewEnabled` and
   * shows the expected-damage / stddev / crit% columns when ON.
   * NEVER calls `applyAction` or appends an event — pure UI flag.
   */
  setPreviewEnabled: (enabled: boolean) => void;
  /**
   * Per `tactical-movement-intent-composer` (design D5): Movement Intent
   * Composer actions. Reducers mutate `movementIntent.items` (each edit clears
   * `lockedMode`); MP / heat / to-hit costs are supplied by the caller from
   * `movement-system` code paths — the store holds no UI-local movement math.
   */
  addPostureAction: (action: PostureActionType, mpCost: number) => void;
  removeIntentItem: (index: number) => void;
  appendWaypoint: (
    leg: Extract<IIntentItem, { kind: 'locomotion' }>['legs'][number],
    finalFacing: Facing,
  ) => void;
  popWaypoint: (restoredFinalFacing: Facing) => void;
  /**
   * Pass `startFacing` to draft (or, when it equals `finalFacing`, clear) a
   * same-hex turn while no waypoint is placed.
   */
  setFinalFacing: (
    finalFacing: Facing,
    finalFacingMpCost: number,
    startFacing?: Facing,
  ) => void;
  /** Compose a backward walk, or go back to moving forwards. */
  setBackward: (backward: boolean) => void;
  resetComposition: () => void;
  /** Record the explicit player Lock-In choice (never auto-picked). */
  lockIn: (mode: MovementType) => void;
  /**
   * Commit the composed intent + locked mode into the existing movement
   * declaration path (the same `applyMovement` route the legacy planner uses),
   * then reset the composition. No-op when there is nothing to commit.
   */
  commitComposedMovement: (
    intent: IMovementIntentState,
    lockedMode: MovementType,
    /** The driver of a swarmed vehicle shakes the squad off with the move. */
    order?: { readonly shakeOffSwarm: true },
  ) => void;
  /**
   * Per `attack-phase-intent-composer` (design D6/D7): Attack Intent
   * Composer actions. Reducers mutate `attackIntent` only — no attack
   * math lives in the store, and nothing declares until the explicit
   * `commitComposedVolley` (Fire) or `holdFire` commit.
   */
  focusAttackTarget: (targetId: string | null) => void;
  toggleWeaponAssignment: (weaponId: string) => void;
  undoLastWeapon: () => void;
  setAssignmentMode: (weaponId: string, mode: WeaponFireMode) => void;
  setComposedTwist: (twist: Facing | null, turret?: VehicleTurret) => void;
  /** Aim at one location of a target; null stops aiming. */
  setAimedLocation: (targetId: string, location: AimedLocation | null) => void;
  /** One assigned weapon's own aim; `null` fires it unaimed. */
  setWeaponAim: (weaponId: string, location: AimedLocation | null) => void;
  /** One assigned weapon's called shot; `null` calls none. */
  setWeaponCall: (weaponId: string, call: CalledShot | null) => void;
  clearAttackIntent: () => void;
  /** Fire: commit the composed twist + volley atomically, then reset. */
  commitComposedVolley: () => void;
  /** Explicit decline-to-attack: lock with no declarations, then reset. */
  holdFire: () => void;
  /** Infantry's leg attack, swarm or letting go, in place of its volley. */
  commitAntiMekOrder: (
    targetId: string,
    attackType: PhysicalAttackType,
  ) => void;
  /** The weapons of a unit this screen may order to shoot at a hex. */
  hexAttackWeapons: (unitId: string) => readonly IWeapon[];
  /** The unit's weight, for the strikes at a building. */
  hexAttackTonnage: (unitId: string) => number | undefined;
  /** Declare the unit's fire at a hex. */
  commitHexAttack: (order: IHexAttackOrder) => void;
  /** Fly a strafing run with the aircraft's energy weapons. */
  commitStrafe: (order: IStrafeOrder) => void;
  /** Drop an aircraft's bombs on hexes it flew over. */
  commitBombing: (order: IBombOrder) => void;
  setFlightOrders: (orders: IAircraftOrders | null) => void;
  /** Fly an aircraft by `orders`; null passes, which flies it straight on. */
  commitFlight: (unitId: string, orders: IAircraftOrders | null) => void;
}

type GameplayStore = GameplayState & GameplayActions;

// =============================================================================
// Initial State
// =============================================================================

const initialState: GameplayState = {
  session: null,
  interactiveSession: null,
  localMatchStatus: 'live',
  localMatchGraceDeadlineMs: null,
  localMatchGraceRemainingMs: null,
  reconnectGraceMs: RECONNECT_GRACE_MS,
  interactivePhase: InteractivePhase.None,
  spectatorMode: null,
  validMovementHexes: [],
  validTargetIds: [],
  hitChance: null,
  ui: DEFAULT_UI_STATE,
  isLoading: false,
  error: null,
  unitWeapons: {},
  maxArmor: {},
  maxStructure: {},
  pilotNames: {},
  heatSinks: {},
  unitSpas: {},
  weaponModesByUnitId: {},
  plannedMovement: null,
  attackPlan: {
    targetUnitId: null,
    selectedWeapons: [],
    weaponModeError: null,
  },
  previewEnabled: false,
  movementIntent: INITIAL_MOVEMENT_INTENT_STATE,
  attackIntent: INITIAL_ATTACK_INTENT_STATE,
  flightOrders: null,
};

/** Discard local drafts without changing the session or selected unit. */
function clearedComposerState(
  state: Pick<GameplayState, 'ui'>,
): Partial<GameplayState> {
  return {
    ...clearAttackComposerState(state.ui),
    movementIntent: resetCompositionReducer(),
    flightOrders: null,
    plannedMovement: null,
    validMovementHexes: [],
  };
}

// =============================================================================
// Store
// =============================================================================

const gameplayStateCreator: StateCreator<GameplayStore> = (set, get) => ({
  ...initialState,

  // -------------------------------------------------------------------------
  // Session lifecycle (delegated to useGameplayStore.session)
  // -------------------------------------------------------------------------
  loadSession: (sessionId) =>
    loadSessionLogic(
      sessionId,
      get,
      set,
      async () => (await import('@/engine/demoBattle')).createDemoBattle(),
      recoverInteractiveSession,
    ),
  setSession: (session) => {
    set({ session, isLoading: false, error: null });
  },
  setInteractiveSession: (interactiveSession) =>
    setInteractiveSessionLogic(interactiveSession, set),
  setSpectatorMode: (interactiveSession, spectatorMode) =>
    setSpectatorModeLogic(interactiveSession, spectatorMode, set),
  setLocalMatchStatus: (status, options) => {
    // Automatic recovery cannot revive a timed-out match; only a session boundary can.
    if (get().localMatchStatus === 'aborted') return;
    if (status === 'live') {
      set({
        localMatchStatus: 'live',
        localMatchGraceDeadlineMs: null,
        localMatchGraceRemainingMs: null,
      });
      return;
    }

    const nowMs = options?.nowMs ?? Date.now();
    if (status === 'aborted') {
      set({
        localMatchStatus: 'aborted',
        localMatchGraceDeadlineMs: nowMs,
        localMatchGraceRemainingMs: 0,
      });
      return;
    }

    const graceMs = options?.graceMs ?? get().reconnectGraceMs;
    const deadlineMs = nowMs + graceMs;
    set({
      localMatchStatus: status,
      reconnectGraceMs: graceMs,
      localMatchGraceDeadlineMs: deadlineMs,
      localMatchGraceRemainingMs: graceMs,
    });
  },
  resetLocalMatchStatus: () => {
    set({
      localMatchStatus: 'live',
      localMatchGraceDeadlineMs: null,
      localMatchGraceRemainingMs: null,
      reconnectGraceMs: RECONNECT_GRACE_MS,
    });
  },
  setLocalMatchGraceDeadline: (deadlineMs, nowMs = Date.now()) => {
    set({
      localMatchGraceDeadlineMs: deadlineMs,
      localMatchGraceRemainingMs:
        deadlineMs === null ? null : Math.max(0, deadlineMs - nowMs),
    });
  },
  setLocalMatchGraceRemaining: (remainingMs, nowMs = Date.now()) => {
    set({
      localMatchGraceDeadlineMs:
        remainingMs === null ? null : nowMs + Math.max(0, remainingMs),
      localMatchGraceRemainingMs:
        remainingMs === null ? null : Math.max(0, remainingMs),
    });
  },
  clearError: () => {
    set({ error: null });
  },
  reset: () => {
    set(initialState);
  },
  clearComposerState: () => set(clearedComposerState),

  // -------------------------------------------------------------------------
  // Interaction actions (delegated to useGameplayStore.interactions)
  // -------------------------------------------------------------------------
  selectUnit: (unitId) => selectUnitLogic(unitId, set),
  setTarget: (unitId) => setTargetLogic(unitId, set),
  toggleWeapon: (weaponId) => toggleWeaponLogic(weaponId, set),
  selectWeapon: (weaponId) => selectWeaponLogic(weaponId, set),
  selectUnitForMovement: (unitId) =>
    selectUnitForMovementLogic(unitId, get, set),
  moveUnit: (unitId, targetHex) => moveUnitLogic(unitId, targetHex, get, set),
  selectAttackTarget: (targetUnitId) =>
    selectAttackTargetLogic(targetUnitId, get, set),
  fireWeapons: () => fireWeaponsLogic(get, set),
  handleInteractiveHexClick: (hex) =>
    handleInteractiveHexClickLogic(
      hex,
      get,
      set,
      get().moveUnit,
      get().clearAttackPlan,
    ),

  // -------------------------------------------------------------------------
  // Phase / AI / engine handshake (delegated to useGameplayStore.helpers)
  // -------------------------------------------------------------------------
  handleAction: (actionId, payload) => {
    if (actionId === 'cancel') {
      get().clearComposerState();
      return;
    }
    const { session, ui, interactiveSession } = get();
    withMirrorDiceNotice(() =>
      handleActionLogic(
        actionId,
        session,
        ui,
        set,
        interactiveSession,
        payload,
      ),
    );
    // Only an accepted pass adopts a new session; a rejected one keeps drafts.
    if (actionId === 'pass-activation' && get().session !== session) {
      usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
      get().clearComposerState();
    }
  },
  runAITurn: (unitId) => {
    const { interactiveSession } = get();
    runAITurnLogic(interactiveSession, set, unitId);
  },
  advanceInteractivePhase: () => {
    const { interactiveSession } = get();
    withMirrorDiceNotice(() =>
      advanceInteractivePhaseLogic(interactiveSession, get, set),
    );
  },
  handleInteractiveTokenClick: (unitId) => {
    const { interactivePhase, interactiveSession, attackPlan, session } = get();

    // Per `add-attack-phase-ui` § 2.3: during WeaponAttack, clicking
    // the *same* token that is currently the active attack target
    // clears the plan (matches the "click again to clear" pattern the
    // spec calls out for the pulsing-ring target). We short-circuit
    // before the generic dispatch so the target isn't immediately
    // re-set by `selectAttackTarget`.
    if (
      session &&
      session.currentState.phase === GamePhase.WeaponAttack &&
      attackPlan.targetUnitId === unitId
    ) {
      get().clearAttackPlan();
      set({ interactivePhase: InteractivePhase.SelectTarget });
      return;
    }

    handleInteractiveTokenClickLogic(
      unitId,
      interactivePhase,
      interactiveSession,
      get,
      set,
      {
        selectUnitForMovement: get().selectUnitForMovement,
        selectAttackTarget: get().selectAttackTarget,
      },
    );
  },
  skipPhase: () => {
    const { interactiveSession } = get();
    skipPhaseLogic(interactiveSession, get, set);
  },
  checkGameOver: (): boolean => {
    const { interactiveSession } = get();
    if (!interactiveSession) return false;

    if (interactiveSession.isGameOver()) {
      const result = interactiveSession.getResult();
      set({
        session: interactiveSession.getSession(),
        interactivePhase: InteractivePhase.GameOver,
      });
      logger.info('Game over', result);
      return true;
    }
    return false;
  },
  stepSpectatorTurn: () => {
    const { interactiveSession } = get();
    if (!interactiveSession) return { continued: false };
    const step = runSpectatorTurn(interactiveSession);
    if (step.continued) set({ session: interactiveSession.getSession() });
    return step;
  },

  // -------------------------------------------------------------------------
  // Movement / attack plan (delegated to useGameplayStore.combatFlows)
  // -------------------------------------------------------------------------
  setPlannedMovement: (plan) => setPlannedMovementLogic(plan, set),
  clearPlannedMovement: () => clearPlannedMovementLogic(set),
  commitPlannedMovement: () => {
    commitPlannedMovementLogic(get, set);
  },
  standActiveUnit: (standUpMode) => standActiveUnitLogic(get, set, standUpMode),
  enterHullDownActiveUnit: () => enterHullDownActiveUnitLogic(get, set),
  goProneActiveUnit: () => goProneActiveUnitLogic(get, set),
  applyRuntimeMovementState: (patch) =>
    applyRuntimeMovementStateForSelectedUnitLogic(get, set, patch),
  setAttackTarget: (unitId) => setAttackTargetLogic(unitId, set),
  togglePlannedWeapon: (weaponId) => togglePlannedWeaponLogic(weaponId, set),
  setPlannedWeaponMode: (weaponId, mode) =>
    setPlannedWeaponModeLogic(weaponId, mode, set),
  clearAttackPlan: () => clearAttackPlanLogic(set),
  commitAttack: () => commitAttackLogic(get, set),
  getAttackPlan: (attackerId) => {
    const state = get();
    return getAttackPlanFor(
      state.attackPlan,
      state.ui.selectedUnitId,
      attackerId,
    );
  },
  // Pure UI flag — flipping it intentionally never touches session
  // state, the attack plan, or the interactive session. The
  // weapon-picker subscribes via the `previewEnabled` selector.
  setPreviewEnabled: (enabled) => set({ previewEnabled: enabled }),

  // -------------------------------------------------------------------------
  // Movement Intent Composer (tactical-movement-intent-composer, design D5)
  // -------------------------------------------------------------------------
  addPostureAction: (action, mpCost) =>
    set((state) => ({
      movementIntent: addPostureActionReducer(
        state.movementIntent,
        action,
        mpCost,
      ),
    })),
  removeIntentItem: (index) =>
    set((state) => ({
      movementIntent: removeIntentItemReducer(state.movementIntent, index),
    })),
  appendWaypoint: (leg, finalFacing) =>
    set((state) => ({
      movementIntent: appendWaypointReducer(
        state.movementIntent,
        leg,
        finalFacing,
      ),
    })),
  popWaypoint: (restoredFinalFacing) =>
    set((state) => ({
      movementIntent: popWaypointReducer(
        state.movementIntent,
        restoredFinalFacing,
      ),
    })),
  setFinalFacing: (finalFacing, finalFacingMpCost, startFacing) =>
    set((state) => ({
      movementIntent: setFinalFacingReducer(
        state.movementIntent,
        finalFacing,
        finalFacingMpCost,
        startFacing,
      ),
    })),
  setBackward: (backward) =>
    set((state) => ({
      movementIntent: setBackwardReducer(state.movementIntent, backward),
    })),
  resetComposition: () =>
    set({ movementIntent: resetCompositionReducer(), flightOrders: null }),
  lockIn: (mode) =>
    set((state) => ({
      movementIntent: lockInReducer(state.movementIntent, mode),
    })),
  commitComposedMovement: (intent, lockedMode, order) => {
    const { interactiveSession, ui } = get();
    if (!interactiveSession || !ui.selectedUnitId) return;

    const unitId = ui.selectedUnitId;
    const unitState =
      interactiveSession.getSession().currentState.units[unitId];
    if (!unitState) return;

    // Translate the composed intent into the single applyMovement-shaped
    // declaration, using the unit's current hex/facing as the path anchor.
    const composed = intentToMovementDeclaration(
      intent,
      lockedMode,
      unitState.position,
      unitState.facing,
    );
    const declaration = order
      ? shakeOffSwarmMove(composed, unitState)
      : composed;
    if (!declaration) {
      // Nothing to commit — still reset the composition so a stale intent
      // never lingers into the next activation.
      set({ movementIntent: resetCompositionReducer() });
      return;
    }

    // Feed the EXISTING movement declaration path: stage the equivalent
    // planned movement, then delegate to the legacy commit so animation,
    // event emission, and phase reset stay byte-identical to a normal move.
    set({
      plannedMovement: {
        unitId,
        destination: declaration.destination,
        facing: declaration.facing,
        movementType: declaration.movementType,
        path: declaration.path,
        backward: declaration.backward,
        backwardHexes: declaration.backwardHexes,
      },
    });
    if (commitPlannedMovementLogic(get, set, order)) {
      set({ movementIntent: resetCompositionReducer() });
      return;
    }
    // Rejected or not declared: the session keeps the engine's events. Drop
    // the staged move and the lock, and keep the draft so the player can
    // amend it; the unit stays selected.
    set({
      plannedMovement: null,
      movementIntent: { ...intent, lockedMode: null },
    });
  },

  // -------------------------------------------------------------------------
  // Attack Intent Composer (attack-phase-intent-composer design D6/D7)
  // -------------------------------------------------------------------------
  focusAttackTarget: (targetId) =>
    set((state) => ({
      attackIntent: focusTargetReducer(state.attackIntent, targetId),
    })),
  toggleWeaponAssignment: (weaponId) =>
    set((state) => ({
      attackIntent: toggleWeaponAssignmentReducer(state.attackIntent, weaponId),
    })),
  undoLastWeapon: () =>
    set((state) => ({
      attackIntent: undoLastWeaponReducer(state.attackIntent),
    })),
  setAssignmentMode: (weaponId, mode) =>
    set((state) => ({
      attackIntent: setAssignmentModeReducer(
        state.attackIntent,
        weaponId,
        mode,
      ),
    })),
  setComposedTwist: (twist, turret) =>
    set((state) => ({
      attackIntent: setComposedTwistReducer(state.attackIntent, twist, turret),
    })),
  setWeaponAim: (weaponId, location) =>
    set((state) => ({
      attackIntent: setWeaponAimReducer(state.attackIntent, weaponId, location),
    })),
  setWeaponCall: (weaponId, call) =>
    set((state) => ({
      attackIntent: setWeaponCallReducer(state.attackIntent, weaponId, call),
    })),
  setAimedLocation: (targetId, location) =>
    set((state) => ({
      attackIntent: setAimedLocationReducer(
        state.attackIntent,
        targetId,
        location,
      ),
    })),
  clearAttackIntent: () => set({ attackIntent: clearAttackIntentReducer() }),
  commitComposedVolley: () => commitComposedVolleyLogic(get, set),
  holdFire: () => holdFireLogic(get, set),
  commitAntiMekOrder: (targetId, attackType) =>
    commitAntiMekOrderLogic(get, set, targetId, attackType),
  hexAttackWeapons: (unitId) =>
    get().interactiveSession?.getUnitWeapons(unitId) ?? [],
  hexAttackTonnage: (unitId) =>
    get().interactiveSession?.getUnitTonnage(unitId),
  commitHexAttack: (order) =>
    commitFireLogic(get, set, (battle) => battle.applyHexAttack(order)),
  commitStrafe: (order) =>
    commitFireLogic(get, set, (battle) => battle.strafe(order)),
  commitBombing: (order) =>
    commitFireLogic(get, set, (battle) => battle.bomb(order)),
  setFlightOrders: (flightOrders) => set({ flightOrders }),
  commitFlight: (unitId, orders) => {
    if (commitFlightLogic(get, set, unitId, orders))
      set({ flightOrders: null });
  },
});

export const useGameplayStore = create<GameplayStore>(gameplayStateCreator);

/** A hosted or solo board uses only the draft reducers. It has no local
 * engine, global subscriptions, persistence or authority to settle an order.
 */
export const BattleDraftContext = createContext<StoreApi<GameplayStore> | null>(
  null,
);
export function createBattleDraft(): StoreApi<GameplayStore> {
  return createStore<GameplayStore>(gameplayStateCreator);
}
export function useBattleDraftStore(): StoreApi<GameplayStore> {
  return useContext(BattleDraftContext) ?? useGameplayStore;
}

// ---------------------------------------------------------------------------
// Selector hooks
// ---------------------------------------------------------------------------

/**
 * Subscribe to the currently selected unit's projection. Selects the
 * three primitives (id / session) separately so Zustand's
 * shallow-equality only re-renders when the relevant inputs change —
 * `projectSelectedUnit` then composes them into the projected shape.
 */
export function useSelectedUnit(): ISelectedUnitProjection | null {
  const id = useGameplayStore((s) => s.ui.selectedUnitId);
  const session = useGameplayStore((s) => s.session);
  return projectSelectedUnit(id, session);
}

// ---------------------------------------------------------------------------
// Selector helper (perf pattern POC)
// ---------------------------------------------------------------------------
//
// Components should pull individual fields via this helper (or call
// `useGameplayStore(selector)` directly) instead of destructuring the
// full store. Destructuring the full store causes the component to
// re-render on ANY state mutation, even when the consumed fields
// haven't changed. Per-field selectors with primitive returns get
// Zustand's reference-equality short-circuit and skip re-renders for
// unrelated mutations.
//
// Pattern:
//   const session = useGameplaySelector((s) => s.session);
//   const phase  = useGameplaySelector((s) => s.interactivePhase);
//
// Note: Zustand's `useStore(selector)` already implements this — the
// helper exists purely to give a named, store-scoped convention so
// follow-up rollouts to other stores can ship matching helpers
// (`selectFromCustomizerStore`, etc.) and grep cleanly.
//
// CAUTION: prefer primitive-returning selectors. If the selector
// returns an object (e.g. `(s) => s.user`) Zustand's default
// reference-equality will re-render on every store mutation that
// recreates the object — use `zustand/shallow` or split into multiple
// primitive selectors to avoid the trap.
export function useGameplaySelector<T>(
  selector: (state: GameplayStore) => T,
): T {
  return useStore(useBattleDraftStore(), selector);
}

// ---------------------------------------------------------------------------
// Composer context boundaries
// ---------------------------------------------------------------------------

/**
 * Every store entry path shares this synchronous boundary, including AI,
 * recovery and phase updates. Same-context refreshes retain the draft.
 * Selection helpers may already have derived overlays for the new unit;
 * preserve those replacements while dropping overlays carried from the old unit.
 */
useGameplayStore.subscribe((state, previous) => {
  const sessionChanged = state.session?.id !== previous.session?.id;
  const phaseChanged =
    state.session?.currentState.phase !== previous.session?.currentState.phase;
  const unitChanged = state.ui.selectedUnitId !== previous.ui.selectedUnitId;
  if (!sessionChanged && !phaseChanged && !unitChanged) return;

  // A staged physical forecast belongs to this session, phase and acting unit,
  // just like the weapon draft. A rejected transition never reaches this point.
  usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  const selectingUnit = unitChanged && !sessionChanged && !phaseChanged;
  useGameplayStore.setState({
    ...clearedComposerState(state),
    validMovementHexes:
      selectingUnit && state.validMovementHexes !== previous.validMovementHexes
        ? state.validMovementHexes
        : [],
    validTargetIds:
      selectingUnit && state.validTargetIds !== previous.validTargetIds
        ? state.validTargetIds
        : [],
  });
});
