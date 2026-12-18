/**
 * usePhaseQueueProjection
 *
 * Projects the current game session's activation queue into a stable,
 * typed surface that the TacticalTurnRail (and any other consumer)
 * can render without reaching into raw session state.
 *
 * Design decisions (per add-tactical-turn-order-and-phase-rail design.md):
 * - The rail is a PROJECTION of session state, NOT an initiative engine.
 *   All ordering logic stays in the game engine; this hook only reads it.
 * - `initiativeOrder` is derived from `session.units` ordered by their
 *   side vs the `firstMover`, then by insertion order (the engine owns
 *   canonical order, this projection just re-reads it).
 * - Blockers are units whose action is not Locked, Revealed, or Resolved and
 *   who are not destroyed/retreated/withdrawn — i.e., they still owe an
 *   action.
 * - Returns a stable empty projection when `session` is null so consumers
 *   don't need null-checks on every render.
 *
 * @spec openspec/specs/game-session-management/spec.md
 *   "Tactical Phase Queue Projection" ADDED requirement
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
import { alternatingOrder } from '@/utils/gameplay/alternatingOrder';
import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';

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
 *    this phase (first-mover side first, then opposing side).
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

// ---------------------------------------------------------------------------
// Phase → missing action label
// ---------------------------------------------------------------------------

/** Human-readable "missing action" label per phase. */
// ---------------------------------------------------------------------------
// Phases that require per-unit actions (alternating-activation phases)
// ---------------------------------------------------------------------------

const ALTERNATING_PHASES = new Set<GamePhase>([
  GamePhase.Movement,
  GamePhase.WeaponAttack,
  GamePhase.PhysicalAttack,
]);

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
): IPhaseQueueProjection {
  const session = useGameplayStore((s) => source ?? s.session);

  return useMemo(() => {
    if (!session) return EMPTY_PROJECTION;

    const { currentState, units: gameUnits } = session;
    const { phase, turn, firstMover, units: unitStates } = currentState;

    // The first mover determines ordering; the active unit determines current
    // ownership once the queue advances.
    const firstMoverSide: GameSide = firstMover ?? GameSide.Player;
    const opposingSide: GameSide =
      firstMoverSide === GameSide.Player ? GameSide.Opponent : GameSide.Player;

    // Build unit lists grouped by side (first-mover side goes first per
    // BattleTech's alternating-activation rule). Within each side we
    // preserve the canonical insertion order from `session.units`.
    const firstMoverUnits: IGameUnit[] = [];
    const opposingUnits: IGameUnit[] = [];
    const unassignedUnits: IGameUnit[] = [];
    const resolvedSideByUnitId = new Map<UnitId, GameSide | null>();
    for (const gameUnit of gameUnits) {
      const resolvedSide =
        unitStates[gameUnit.id]?.side ?? gameUnit.side ?? null;
      resolvedSideByUnitId.set(gameUnit.id, resolvedSide);
      if (resolvedSide === firstMoverSide) {
        firstMoverUnits.push(gameUnit);
      } else if (resolvedSide === opposingSide) {
        opposingUnits.push(gameUnit);
      } else {
        unassignedUnits.push(gameUnit);
      }
    }

    // For alternating phases the activation order is strictly interleaved:
    // F[0], O[0], F[1], O[1], … (BattleTech standard). For non-alternating
    // phases (Initiative, Heat, End) the full list is still meaningful
    // for display purposes but no unit "acts" individually.
    let activationOrder: UnitId[];
    if (ALTERNATING_PHASES.has(phase)) {
      activationOrder = alternatingOrder(firstMoverUnits, opposingUnits).map(
        (unit) => unit.id,
      );
    } else {
      // Non-alternating: show all units, first-mover side first.
      activationOrder = [...firstMoverUnits, ...opposingUnits].map((u) => u.id);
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
      !completed && ALTERNATING_PHASES.has(phase)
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

    for (const unitId of actionOrder) {
      const state = unitStates[unitId];
      if (!state) continue;

      // Only alternating phases have per-unit lock requirements.
      if (!ALTERNATING_PHASES.has(phase)) continue;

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
    const activeUnitId = ALTERNATING_PHASES.has(phase)
      ? getActivePhaseUnitId(session)
      : null;
    const activeSide = activeUnitId
      ? (resolvedSideByUnitId.get(activeUnitId) ?? firstMoverSide)
      : firstMoverSide;

    return {
      round: turn,
      phase,
      activeSide,
      activeUnitId,
      initiativeOrder,
      unresolvedUnits,
      blockers,
    };
  }, [session]);
}
