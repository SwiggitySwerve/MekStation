/**
 * Which movement effects the focused unit may show. The local actor shows
 * its real draft through the composer's own decision. Any other visible ally
 * shows the move it applied this turn, priced by the shared to-hit rules.
 * Enemies, hidden units and units without real figures show nothing.
 */
import {
  GameEventType,
  GamePhase,
  type IBudgetOption,
  type IGameEvent,
  type IHexTerrain,
  type IMovementDeclaredPayload,
  type IUnitGameState,
  type MovementType,
} from '@/types/gameplay';
import { declaredMovementHeatForUnit } from '@/utils/gameplay/movement/declaredHeat';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';
import {
  calculateAttackerMovementModifier,
  calculateTMM,
} from '@/utils/gameplay/toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { movementDecision } from '../MovementIntentComposer/movementDecision';

export interface IFocusedMovementEffects extends Pick<
  IBudgetOption,
  'heatGenerated' | 'attackerToHitModifier' | 'evasion'
> {
  readonly mode: MovementType;
  /** Only a drafted route has a real cost and capacity. */
  readonly route?: { readonly spent: number; readonly capacity: number };
}

type FocusedView = Pick<
  IGameplayLayoutViewProps,
  | 'session'
  | 'phaseQueueProjection'
  | 'playerSide'
  | 'composerDockContext'
  | 'visibleEvents'
  | 'isHiddenFromViewer'
  | 'hexTerrain'
>;

/** The local actor's own draft, or `null` when this unit is not drafting. */
function draftEffects(
  view: FocusedView,
  unitId: string,
  itemCount: number,
): IFocusedMovementEffects | null | undefined {
  const { session, phaseQueueProjection: queue, playerSide } = view;
  const context = view.composerDockContext;
  const drafting =
    session.currentState.phase === GamePhase.Movement &&
    queue.activeUnitId === unitId &&
    queue.activeSide === playerSide &&
    context?.active === true &&
    context.unit?.id === unitId;
  if (!drafting) return undefined;
  const decision = movementDecision(
    itemCount,
    context.budgetOptions ?? [],
    context.choice?.[0],
  );
  const budget = decision.preview;
  if (!budget || decision.overEveryBudget) return null;
  return {
    mode: budget.mode,
    heatGenerated: budget.heatGenerated,
    attackerToHitModifier: budget.attackerToHitModifier,
    evasion: budget.evasion,
    route: decision.stationaryLockIn
      ? undefined
      : { spent: budget.ledgerMp, capacity: budget.budgetMp },
  };
}

function lastMoveThisTurn(
  events: readonly IGameEvent[],
  unitId: string,
  turn: number,
): IGameEvent | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.turn !== turn || event.type !== GameEventType.MovementDeclared)
      continue;
    const payload = event.payload as IMovementDeclaredPayload;
    if (payload.unitId === unitId) return event;
  }
  return undefined;
}

function featuresAt(terrain: readonly IHexTerrain[], unit: IUnitGameState) {
  const { q, r } = unit.position;
  return (
    terrain.find((hex) => hex.coordinate.q === q && hex.coordinate.r === r)
      ?.features ?? []
  );
}

/** A visible ally's applied move from this turn's authoritative record. */
function appliedEffects(
  view: FocusedView,
  unit: IUnitGameState,
): IFocusedMovementEffects | null {
  const { currentState } = view.session;
  const { turn } = currentState;
  const events = view.visibleEvents;
  const mode = unit.movementThisTurn;
  const move = lastMoveThisTurn(events, unit.id, turn);
  // A move the state no longer reflects (undone or replaced) is stale.
  if (!move || movementAsMade(events, move).movementType !== mode) return null;
  const target = buildWeaponAttackTargetToHitState(
    unit,
    false,
    featuresAt(view.hexTerrain, unit),
  );
  return {
    mode,
    heatGenerated:
      declaredMovementHeatForUnit(
        events.filter((event) => event.turn === turn),
        unit.id,
      ) ?? 0,
    attackerToHitModifier: calculateAttackerMovementModifier(mode, target)
      .value,
    evasion: calculateTMM(mode, unit.hexesMovedThisTurn, target).value,
  };
}

export function focusedMovementEffects(
  view: FocusedView,
  unitId: string | null,
  itemCount: number,
): IFocusedMovementEffects | null {
  if (!unitId || view.isHiddenFromViewer(unitId)) return null;
  const unit = view.session.currentState.units[unitId];
  if (!unit || unit.side !== view.playerSide || unit.destroyed) return null;
  const draft = draftEffects(view, unitId, itemCount);
  return draft !== undefined ? draft : appliedEffects(view, unit);
}
