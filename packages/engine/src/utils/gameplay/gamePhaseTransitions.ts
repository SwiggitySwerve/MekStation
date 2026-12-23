/**
 * The one GamePhase transition table.
 *
 * Every driver that needs "which phase comes next" derives the edge from
 * here: `advancePhase` (and so the interactive session, `runToCompletion`
 * and the multiplayer server) and the GM advance-phase preview. The phase
 * list in turn order, `GAME_PHASE_ORDER`, lives beside the `GamePhase` enum
 * in `@/types/gameplay`.
 *
 * Phase strings are persisted in `event_json`, journals and the replay
 * schema. Never rename a `GamePhase` value. The reducer
 * (`applyPhaseChanged`) deliberately stays permissive about `toPhase` so old
 * journals and replay packs keep loading; this guard applies to writers.
 */

import { GamePhase, type IGameSession } from '@/types/gameplay';

import {
  isEarlyPhysical,
  participatesInPhysicalWindow,
} from './physicalTiming';

/** `Record<GamePhase, …>` makes a missing or extra phase a compile error. */
const NEXT_PHASE: Readonly<Record<GamePhase, GamePhase>> = {
  [GamePhase.Initiative]: GamePhase.Movement,
  [GamePhase.Movement]: GamePhase.WeaponAttack,
  [GamePhase.WeaponAttack]: GamePhase.PhysicalAttack,
  [GamePhase.PhysicalAttack]: GamePhase.Heat,
  [GamePhase.Heat]: GamePhase.End,
  [GamePhase.End]: GamePhase.Initiative,
};

/**
 * The phase after `phase`. A value outside the enum (corrupt or hand-edited
 * state) restarts at Initiative, as the old hard-coded array did.
 */
export function nextPhase(phase: GamePhase, session?: IGameSession): GamePhase {
  if (session?.currentState.sequencedTurns) {
    if (
      phase === GamePhase.Movement &&
      Object.values(session.currentState.units).some((unit) =>
        participatesInPhysicalWindow(session, unit, true),
      )
    )
      return GamePhase.PhysicalAttack;
    if (
      phase === GamePhase.PhysicalAttack &&
      isEarlyPhysical(session.currentState)
    )
      return GamePhase.WeaponAttack;
  }
  return NEXT_PHASE[phase] ?? GamePhase.Initiative;
}

/** True only for the single edge the table allows out of `from`. */
export function isLegalPhaseTransition(
  from: GamePhase,
  to: GamePhase,
  session?: IGameSession,
): boolean {
  return Object.hasOwn(NEXT_PHASE, from) && nextPhase(from, session) === to;
}

/** A transition into Initiative from any other phase opens the next turn. */
export function isTurnBoundary(from: GamePhase, to: GamePhase): boolean {
  return to === GamePhase.Initiative && from !== GamePhase.Initiative;
}
