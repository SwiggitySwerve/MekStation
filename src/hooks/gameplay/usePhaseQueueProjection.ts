/**
 * usePhaseQueueProjection
 *
 * Projects the current game session's activation queue into a stable,
 * typed surface that the TacticalTurnRail (and any other consumer)
 * can render without reaching into raw session state.
 *
 * Design decisions:
 * - The rail is a PROJECTION of session state, NOT an initiative engine.
 *   All ordering logic stays in the game engine; this hook only reads it.
 * - `initiativeOrder` is derived from `session.units` ordered by their
 *   side's place in the acting order, then by insertion order (the engine owns
 *   canonical order, this projection just re-reads it).
 * - Blockers are units whose action is not Locked, Revealed, or Resolved and
 *   who are not destroyed/retreated/withdrawn — i.e., they still owe an
 *   action.
 * - Returns a stable empty projection when `session` is null so consumers
 *   don't need null-checks on every render.
 */

import { useMemo } from 'react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';
import type { UnitId } from '@/types/gameplay/TacticalShellInterfaces';

import { getPhaseMissingActionLabel } from '@/components/gameplay/EventLogDisplay.helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionCoreTypes';
import { getPhaseActivationOrder } from '@/utils/gameplay/gameSession';
import {
  isActivationComplete,
  phaseAlternation,
  sideActingOrder,
} from '@/utils/gameplay/gameSessionActivation';

import { hasPhaseQueue, projectActiveUnitId } from './phaseQueueProjection';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * A unit that has not yet completed its required action for the current
 * phase. The `missingAction` string is human-readable and phase-scoped
 * (e.g. "movement", "weapon fire").
 */
export interface IPhaseBlocker {
  readonly unitId: UnitId;
  readonly side: GameSide;
  readonly phase: GamePhase;
  readonly missingAction: string;
}

/**
 * Snapshot of the current activation queue.
 *
 * Per the spec's "Tactical Phase Queue Projection" requirement:
 *  - `initiativeOrder`: full list of unit IDs in the order they activate
 *    this phase (first-mover side first, then the other sides).
 *  - `unresolvedUnits`: subset of `initiativeOrder` that still owe an
 *    action (not Locked/Revealed/Resolved and still in play).
 *  - `blockers`: same as unresolvedUnits but with richer context so the
 *    Phase Progression Controls can surface the reason the phase cannot
 *    advance.
 */
export interface IPhaseQueueProjection {
  readonly round: number;
  readonly phase: GamePhase;
  readonly activeSide: GameSide;
  /** Next eligible unit whose phase action is unfinished, or null. */
  readonly activeUnitId: UnitId | null;
  /** All units in activation order for this phase. */
  readonly initiativeOrder: readonly UnitId[];
  /** Units that still owe an action. */
  readonly unresolvedUnits: readonly UnitId[];
  /** Rich blocker list for Phase Progression Controls. */
  readonly blockers: readonly IPhaseBlocker[];
}

// Empty fallback (returned when no session is loaded)
// ---------------------------------------------------------------------------

const EMPTY_PROJECTION: IPhaseQueueProjection = {
  round: 0,
  phase: GamePhase.Initiative,
  activeSide: GameSide.Player,
  activeUnitId: null,
  initiativeOrder: [],
  unresolvedUnits: [],
  blockers: [],
};

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Returns a typed projection of the current game phase's activation queue.
 *
 * Selector memoised inside `useMemo` so component re-renders only on
 * structural changes to session state (phase, turn, unit lock states).
 *
 * Wave 8 visibility note: opponent-fog filtering will gate rail projection by
 * viewerPlayerId once multi-viewer visibility lands.
 */
export function usePhaseQueueProjection(
  source?: IGameSession,
  /** The player's own pick, where the turn does not name the unit. */
  picked?: { readonly unitId: UnitId | null },
): IPhaseQueueProjection {
  const session = useGameplayStore((s) => source ?? s.session);
  const pickedId = picked?.unitId;

  return useMemo(() => {
    if (!session) return EMPTY_PROJECTION;

    const { currentState } = session;
    // A reinforcement still on its way has no place in the order.
    const gameUnits = session.units.filter(
      ({ id }) => !currentState.reinforcements?.[id],
    );
    const { phase, turn, units: unitStates } = currentState;

    // The sides in the order they act (first mover first); the active unit
    // determines current ownership once the queue advances.
    const actingOrder = sideActingOrder(currentState);
    const firstMoverSide: GameSide = actingOrder[0] ?? GameSide.Player;

    // One unit list per side. Within each side we preserve the canonical
    // insertion order from `session.units`.
    const bySide = new Map<GameSide, IGameUnit[]>(
      actingOrder.map((side) => [side, []]),
    );
    const unassignedUnits: IGameUnit[] = [];
    const resolvedSideByUnitId = new Map<UnitId, GameSide | null>();
    for (const gameUnit of gameUnits) {
      const resolvedSide =
        unitStates[gameUnit.id]?.side ?? gameUnit.side ?? null;
      resolvedSideByUnitId.set(gameUnit.id, resolvedSide);
      const list = resolvedSide ? bySide.get(resolvedSide) : undefined;
      (list ?? unassignedUnits).push(gameUnit);
    }
    const sideLists = [...bySide.values()];

    // For alternating phases the activation order is strictly interleaved:
    // one unit per side in turn (BattleTech standard). For non-alternating
    // phases (Initiative, Heat, End) the full list is still meaningful
    // for display purposes but no unit "acts" individually.
    let activationOrder: UnitId[];
    if (hasPhaseQueue(phase)) {
      activationOrder = phaseAlternation(
        currentState,
        ...sideLists.map((units) => units.map(({ id }) => id)),
      );
    } else {
      // Non-alternating: show all units, first-mover side first.
      activationOrder = sideLists.flat().map((u) => u.id);
    }
    // The engine filters each force BEFORE interleaving. Keep this eligible
    // queue separate from the full display roster so terminal units remain
    // visible without changing which live actor owns the cursor.
    // A concession can leave pending locks in the final snapshot. No unit
    // owes an order once the battle ends, even in the middle of a phase.
    const completed =
      currentState.sequencedTurns &&
      currentState.status === GameStatus.Completed;
    const actionOrder =
      !completed && hasPhaseQueue(phase)
        ? getPhaseActivationOrder(session)
        : [];
    // Side-less units remain visible but never acquire action debt or ownership.
    // The two melee windows include different survivors. Showing everyone
    // would mark units that never had an activation here as already acted.
    const initiativeOrder =
      !completed &&
      currentState.sequencedTurns &&
      phase === GamePhase.PhysicalAttack
        ? actionOrder
        : [...activationOrder, ...unassignedUnits.map((unit) => unit.id)];

    // Unresolved units: in play (not destroyed/retreated/withdrawn) AND
    // lockState is not Resolved.
    const missingAction = getPhaseMissingActionLabel(phase);

    const unresolvedUnits: UnitId[] = [];
    const blockers: IPhaseBlocker[] = [];

    // A view lacks units, so whether anyone is left comes with it. Nobody
    // knows whether a unit out of sight has acted.
    const { fogView } = currentState;
    const waiting = fogView && !fogView.activeSide ? [] : actionOrder;
    for (const unitId of waiting) {
      const state = unitStates[unitId];
      if (!state || fogView?.contacts[unitId]?.seen === false) continue;

      if (!isActivationComplete(state)) {
        const resolvedSide = resolvedSideByUnitId.get(unitId);
        if (!resolvedSide) continue;

        unresolvedUnits.push(unitId);
        blockers.push({
          unitId,
          side: resolvedSide,
          phase,
          missingAction,
        });
      }
    }

    // Match the engine's actor identity, independent of roster shrinkage.
    const nextId = projectActiveUnitId(session);
    const activeUnitId = pickedId === undefined ? nextId : pickedId;
    // A view tells whose turn it is even when it cannot name the unit.
    const activeSide =
      (nextId && resolvedSideByUnitId.get(nextId)) ||
      fogView?.activeSide ||
      firstMoverSide;

    return {
      round: turn,
      phase,
      activeSide,
      activeUnitId,
      initiativeOrder,
      unresolvedUnits,
      blockers,
    };
  }, [session, pickedId]);
}
