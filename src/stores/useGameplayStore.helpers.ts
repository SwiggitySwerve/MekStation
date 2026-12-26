import type { InteractiveSession } from '@/engine/GameEngine';

// Benign module cycle: `useGameplayStore.attackIntent` imports the
// InteractivePhase enum from this file; both references resolve at call
// time (never during module evaluation), so ES live bindings keep this safe.
import { focusTargetReducer } from '@/lib/battle-session/planning/attackIntent';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  IGameSession,
  IGameplayUIState,
  IUnitToken,
  IWeaponStatus,
  GamePhase,
  GameSide,
  type IAttackIntentState,
} from '@/types/gameplay';
import { deriveValidWeaponTargetIds } from '@/utils/gameplay/combatTargetIds';
import { isComputerPlayed } from '@/utils/gameplay/computerPlayed';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

import {
  shouldWaitForAnimations,
  waitForAnimationQueueDrain,
} from './useGameplayStore.phaseAnimation';
import { withWeaponsAboard } from './weaponStatus';
export {
  handleActionLogic,
  type IGameplayActionPayload,
} from './useGameplayStore.actionHandlers';

export enum InteractivePhase {
  None = 'none',
  AwaitPhaseStart = 'await_phase_start',
  SelectUnit = 'select_unit',
  SelectMovement = 'select_movement',
  SelectTarget = 'select_target',
  SelectWeapons = 'select_weapons',
  AITurn = 'ai_turn',
  GameOver = 'game_over',
}

/**
 * Minimal state shape used by gameplay helper functions.
 * Covers only the properties accessed by the helpers.
 */
interface GameplayHelperState {
  session: IGameSession | null;
  ui: IGameplayUIState;
  interactivePhase: InteractivePhase;
  validMovementHexes: readonly { q: number; r: number }[];
  validTargetIds: readonly string[];
  hitChance: number | null;
  unitWeapons: Record<string, readonly IWeaponStatus[]>;
  attackIntent: IAttackIntentState;
}

/**
 * Zustand set function type for gameplay helpers.
 * Supports both partial updates and updater functions.
 */
type SetFn = {
  (partial: Partial<GameplayHelperState>): void;
  (fn: (state: GameplayHelperState) => Partial<GameplayHelperState>): void;
};

/**
 * Zustand get function type for gameplay helpers.
 */
type GetFn = () => GameplayHelperState;

export function runAITurnLogic(
  interactiveSession: InteractiveSession | null,
  set: SetFn,
  unitId?: string,
): void {
  if (!interactiveSession) return;

  set({ interactivePhase: InteractivePhase.AITurn });

  try {
    if (interactiveSession.getState().sequencedTurns) {
      const current = interactiveSession.getSession();
      const winner = pendingInitiativeWinner(current);
      const side = unitId && current.currentState.units[unitId]?.side;
      if (winner === GameSide.Opponent && !unitId)
        interactiveSession.advancePhase(opposingSide(winner));
      else if (
        unitId &&
        unitId === getActivePhaseUnitId(current) &&
        side &&
        (side === GameSide.Opponent || isComputerPlayed(current, unitId))
      )
        interactiveSession.runAITurn(side, unitId);
      else if (
        !unitId &&
        current.currentState.fogView?.activeSide === GameSide.Opponent
      )
        // The player cannot see which unit acts; the battle knows.
        interactiveSession.runAITurn(GameSide.Opponent);
      else if (
        !unitId &&
        current.currentState.phase === GamePhase.End &&
        canAdvancePhase(current)
      )
        interactiveSession.advancePhase();
      return;
    }
    if (unitId) {
      interactiveSession.runAITurn(GameSide.Opponent, unitId);
      return;
    }

    const state = interactiveSession.getState();

    if (state.phase === GamePhase.Movement) {
      interactiveSession.runAITurn(GameSide.Opponent);
      interactiveSession.advancePhase();
    }

    if (interactiveSession.getState().phase === GamePhase.WeaponAttack) {
      interactiveSession.runAITurn(GameSide.Opponent);
      interactiveSession.advancePhase();
    }

    if (interactiveSession.getState().phase === GamePhase.PhysicalAttack) {
      interactiveSession.runAITurn(GameSide.Opponent);
      interactiveSession.advancePhase();
    }

    if (interactiveSession.getState().phase === GamePhase.Heat) {
      interactiveSession.advancePhase();
    }

    if (interactiveSession.getState().phase === GamePhase.End) {
      interactiveSession.advancePhase();
    }
  } finally {
    const gameOver = interactiveSession.isGameOver();

    set({
      session: interactiveSession.getSession(),
      interactivePhase: gameOver
        ? InteractivePhase.GameOver
        : InteractivePhase.SelectUnit,
    });
  }
}

export function advanceInteractivePhaseLogic(
  interactiveSession: InteractiveSession | null,
  get: GetFn,
  set: SetFn,
): void {
  const state = get();
  if (!interactiveSession || !state.session) return;
  if (
    state.session.currentState.sequencedTurns &&
    !canAdvancePhase(interactiveSession.getSession())
  )
    return;
  if (shouldWaitForAnimations()) {
    waitForAnimationQueueDrain(() =>
      advanceInteractivePhaseLogic(interactiveSession, get, set),
    );
    return;
  }

  // Every phase advances through the interactive session, PhysicalAttack
  // included: leaving it resolves the declared physical attacks, and without it
  // the UI's Physical advance was a silent no-op.
  interactiveSession.advancePhase();
  resetInteractiveSelection(interactiveSession, state, set);
}

function resetInteractiveSelection(
  interactiveSession: InteractiveSession,
  state: GameplayHelperState,
  set: SetFn,
): void {
  const gameOver = interactiveSession.isGameOver();

  set({
    session: interactiveSession.getSession(),
    interactivePhase: gameOver
      ? InteractivePhase.GameOver
      : InteractivePhase.SelectUnit,
    validMovementHexes: [],
    validTargetIds: [],
    hitChance: null,
    ui: {
      ...state.ui,
      selectedUnitId: null,
      targetUnitId: null,
      queuedWeaponIds: [],
    },
  });
}

function buildCombatProjectionTokens(
  state: ReturnType<InteractiveSession['getState']>,
  session: IGameSession | null,
  selectedUnitId: string,
): readonly IUnitToken[] {
  const unitInfoById = new Map(
    (session?.units ?? []).map((unit) => [
      unit.id,
      { name: unit.name, side: unit.side },
    ]),
  );

  return Object.entries(state.units).map(([unitId, unitState]) => {
    const unitInfo = unitInfoById.get(unitId) ?? {
      name: unitId,
      side: unitState.side,
    };
    return unitStateToToken(unitId, unitState, unitInfo, {
      isSelected: unitId === selectedUnitId,
      isValidTarget: false,
      isActiveTarget: false,
    });
  });
}

function deriveSelectableWeaponTargetIds(
  interactiveSession: InteractiveSession,
  storeState: GameplayHelperState,
  selectedUnitIdOverride?: string,
): readonly string[] {
  const selectedUnitId = selectedUnitIdOverride ?? storeState.ui.selectedUnitId;
  if (!selectedUnitId) return [];

  const currentState = interactiveSession.getState();
  const grid =
    typeof interactiveSession.getGrid === 'function'
      ? interactiveSession.getGrid()
      : null;
  if (!grid) {
    const selectedUnit = currentState.units[selectedUnitId];
    if (!selectedUnit) return [];
    return Object.entries(currentState.units)
      .filter(([, candidate]) => {
        return (
          candidate.side !== selectedUnit.side &&
          getUnitOperability(candidate).onField
        );
      })
      .map(([unitId]) => unitId);
  }

  const config = storeState.session?.config;
  return deriveValidWeaponTargetIds({
    currentState,
    selectedUnitId,
    tokens: buildCombatProjectionTokens(
      currentState,
      storeState.session,
      selectedUnitId,
    ),
    mapRadius: config?.mapRadius ?? grid.config.radius,
    optionalRules: config?.optionalRules,
    environmentalConditions: config?.environmentalConditions,
    grid,
    unitWeapons: withWeaponsAboard(
      storeState.unitWeapons,
      currentState.units,
      grid,
    ),
  });
}

interface InteractiveTokenClickActions {
  selectUnitForMovement: (unitId: string) => void;
  selectAttackTarget: (unitId: string) => void;
}

export function handleInteractiveTokenClickLogic(
  unitId: string,
  interactivePhase: InteractivePhase,
  interactiveSession: InteractiveSession | null,
  get: GetFn,
  set: SetFn,
  actions: InteractiveTokenClickActions,
): void {
  if (!interactiveSession) return;

  const state = interactiveSession.getState();
  const unit = state.units[unitId];
  if (!unit || unit.destroyed) return;
  if (
    state.sequencedTurns &&
    unit.side === GameSide.Player &&
    (unitId !== getActivePhaseUnitId(interactiveSession.getSession()) ||
      isComputerPlayed(interactiveSession.getSession(), unitId))
  )
    return;

  if (interactivePhase === InteractivePhase.AwaitPhaseStart) {
    set((storeState) => ({
      ui: { ...storeState.ui, selectedUnitId: unitId },
      validMovementHexes: [],
      validTargetIds: [],
      hitChance: null,
    }));
    return;
  }

  if (state.phase === GamePhase.Movement && unit.side === GameSide.Player) {
    actions.selectUnitForMovement(unitId);
    return;
  }

  if (state.phase === GamePhase.WeaponAttack) {
    handleWeaponAttackTokenClick({
      unitId,
      unitSide: unit.side,
      interactivePhase,
      interactiveSession,
      get,
      set,
      selectAttackTarget: actions.selectAttackTarget,
    });
    return;
  }

  if (
    unit.side === GameSide.Player &&
    interactivePhase === InteractivePhase.SelectUnit
  ) {
    actions.selectUnitForMovement(unitId);
  }
}

interface WeaponAttackTokenClickContext {
  readonly unitId: string;
  readonly unitSide: GameSide;
  readonly interactivePhase: InteractivePhase;
  readonly interactiveSession: InteractiveSession;
  readonly get: GetFn;
  readonly set: SetFn;
  readonly selectAttackTarget: (unitId: string) => void;
}

function handleWeaponAttackTokenClick(
  context: WeaponAttackTokenClickContext,
): void {
  if (
    context.unitSide === GameSide.Player &&
    context.interactivePhase === InteractivePhase.SelectUnit
  ) {
    selectWeaponAttacker(context);
    return;
  }

  if (context.unitSide !== GameSide.Opponent) return;

  if (context.interactivePhase === InteractivePhase.SelectTarget) {
    focusWeaponTarget(context, WeaponTargetFocusMode.Initial);
    return;
  }

  if (context.interactivePhase === InteractivePhase.SelectWeapons) {
    focusWeaponTarget(context, WeaponTargetFocusMode.Refocus);
  }
}

enum WeaponTargetFocusMode {
  /** First enemy click from SelectTarget. */
  Initial = 'initial',
  /** Later enemy click from SelectWeapons, moving the working target. */
  Refocus = 'refocus',
}

/**
 * Target-first map interaction (attack-phase-intent-composer, D6;
 * tactical-attack-intent, "Target-first focus drives weapon toggles"): an
 * enemy click focuses the composer's working target so weapon toggles assign
 * against it. Never declares anything itself; the legacy attackPlan update is
 * the transitional single-target mirror and follows only valid targets.
 * Existing assignments keep their targets.
 *
 * A click on an enemy fog hides from the viewer changes nothing, so it never
 * reveals what fog hides. The first focus admits a visible invalid enemy so
 * the palette can explain why it is blocked; a refocus admits only a valid
 * target, so a stray click never drops the working target.
 */
function focusWeaponTarget(
  context: WeaponAttackTokenClickContext,
  mode: WeaponTargetFocusMode,
): void {
  const storeState = context.get();
  if (isHiddenFromInteractiveViewer(context, storeState.session)) return;

  const targetIds =
    mode === WeaponTargetFocusMode.Initial &&
    storeState.validTargetIds.length > 0
      ? storeState.validTargetIds
      : deriveSelectableWeaponTargetIds(context.interactiveSession, storeState);
  const isValidTarget = targetIds.includes(context.unitId);
  if (!isValidTarget && mode === WeaponTargetFocusMode.Refocus) return;

  context.set((state) => ({
    attackIntent: focusTargetReducer(state.attackIntent, context.unitId),
  }));
  if (isValidTarget) context.selectAttackTarget(context.unitId);
}

function isHiddenFromInteractiveViewer(
  context: WeaponAttackTokenClickContext,
  session: IGameSession | null,
): boolean {
  if (!session || session.config.fogOfWar !== true) return false;
  const grid =
    typeof context.interactiveSession.getGrid === 'function'
      ? context.interactiveSession.getGrid()
      : null;
  const viewer = buildViewerVisibility(session, grid, GameSide.Player);
  return isUnitHiddenFromViewer(viewer, context.unitId);
}

function selectWeaponAttacker(context: WeaponAttackTokenClickContext): void {
  const targetIds = deriveSelectableWeaponTargetIds(
    context.interactiveSession,
    context.get(),
    context.unitId,
  );
  context.set((state) => ({
    ui: { ...state.ui, selectedUnitId: context.unitId },
    interactivePhase: InteractivePhase.SelectTarget,
    validTargetIds: targetIds,
  }));
}

export function skipPhaseLogic(
  interactiveSession: InteractiveSession | null,
  get: GetFn,
  set: SetFn,
): void {
  if (!interactiveSession) return;
  if (
    get().session?.currentState.sequencedTurns &&
    !canAdvancePhase(interactiveSession.getSession())
  )
    return;

  if (shouldWaitForAnimations()) {
    waitForAnimationQueueDrain(() =>
      skipPhaseLogic(interactiveSession, get, set),
    );
    return;
  }

  interactiveSession.advancePhase();
  resetInteractiveSelection(interactiveSession, get(), set);
}
