/**
 * Turn-Ownership Gate — derive whether the local player may act.
 *
 * The networked game surface
 * enables intent-producing controls ONLY when the local player's side
 * is the active side for a phase that accepts that side's intents. At
 * all other times the surface renders a passive "waiting for opponent"
 * indicator.
 *
 * The gate is **advisory UX** — the server independently rejects a
 * smuggled or out-of-phase intent regardless of what this module
 * returns (D4 / Risks "A player acts during the opponent's turn"). It
 * exists so a player is not handed dead controls during the opponent's
 * turn, not as a security boundary.
 *
 * Side derivation:
 *   - The local player's side comes from the lobby seat assignment —
 *     the seat the local `playerId` occupies (`battleSidesOfSeats`).
 *   - The active side comes from the mirror's `IGameState`: in the
 *     alternating Movement / WeaponAttack / PhysicalAttack phases the
 *     engine identifies the next eligible unit with an unfinished action.
 *     Eligibility changes cannot move a numeric cursor past a pending actor.
 */

import {
  sideAssignmentsOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
import {
  COMPUTER_CONTROLLER,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { fieldCommands, unitCommander, type UnitOwners } from './unitCommand';

// Local side

/**
 * The phases that accept a side's intents. Initiative is server-rolled,
 * Heat is server-resolved, and the End phase only runs cleanup — none
 * collect a player declaration, so intent controls stay disabled in
 * them even for the active side. A player may still `endPhase` /
 * `concede` from any phase; those are gated separately by the surface.
 */
const INTENT_PHASES: ReadonlySet<GamePhase> = new Set([
  GamePhase.Movement,
  GamePhase.WeaponAttack,
  GamePhase.PhysicalAttack,
]);

/**
 * Resolve the `GameSide` the local player controls from the lobby seat
 * array. Returns `null` when the player occupies no seat (spectator, or
 * the seats snapshot has not arrived yet) — the surface treats a `null`
 * side as "no controls" so a smuggled intent is impossible from the UI.
 *
 * The server assigns the sides by the same `battleSidesOfSeats`.
 */
export function localSideFromSeats(
  seats: readonly IMatchSeat[],
  playerId: string | null | undefined,
): GameSide | null {
  return localSidesFromSeats(seats, playerId)[0] ?? null;
}

/**
 * Every side the local player controls, in seat order: more than one for a
 * host whose friends play at the same computer.
 */
export function localSidesFromSeats(
  seats: readonly IMatchSeat[],
  playerId: string | null | undefined,
): readonly GameSide[] {
  if (!playerId) return [];
  return sidesOfPlayer(
    sideAssignmentsOfSeats(seats.filter(isPlayingSeat)),
    playerId,
  );
}

// Active side

/**
 * The side that may act in the mirror's current phase, or `null` when
 * no side acts (a server-only phase such as Initiative / Heat / End, a
 * pre-`GameStarted` mirror, or a completed match).
 *
 * Derived purely from the mirror's `IGameState` — never from local
 * engine resolution.
 */
export function activeSideFromSession(
  session: IGameSession | null,
): GameSide | null {
  if (!session) return null;
  const state = session.currentState;
  if (state.status !== GameStatus.Active) return null;
  if (!INTENT_PHASES.has(state.phase)) return pendingInitiativeWinner(session);
  // A view names the side also when the acting unit may not be known.
  if (state.fogView) return state.fogView.activeSide;
  const activeUnitId = getActivePhaseUnitId(session);
  if (!activeUnitId) return null;
  return (
    state.units[activeUnitId]?.side ??
    session.units.find((unit) => unit.id === activeUnitId)?.side ??
    null
  );
}

/**
 * The players from any one of whom the battle waits for its next order: who
 * commands the acting unit, or whoever may choose the order or end the phase.
 */
export function awaitedCommanders(
  owners: UnitOwners,
  session: IGameSession | null,
  seats: readonly IMatchSeat[],
): readonly string[] {
  if (session?.currentState.status !== GameStatus.Active) return [];
  const units = battleUnits(session.currentState);
  const active = getActivePhaseUnitId(session);
  const commander = active ? unitCommander(owners, units, active) : undefined;
  if (commander !== undefined)
    return commander === null || commander === COMPUTER_CONTROLLER
      ? []
      : [commander];
  const side = activeSideFromSession(session);
  // A view does not name every unit of another side, but its seats are known.
  const fighting = session.currentState.fogView
    ? sideAssignmentsOfSeats(seats.filter(isPlayingSeat)).map((each) => ({
        ...each,
        commander: each.playerId,
      }))
    : fieldCommands(owners, units);
  return Array.from(
    new Set(
      fighting.flatMap((each) =>
        (side === null || each.side === side) &&
        each.commander !== COMPUTER_CONTROLLER
          ? [each.commander]
          : [],
      ),
    ),
  );
}

/**
 * The viewer's own acting unit for the current sequenced order. A token
 * click never overrides the server's activation. Seatless and spectator
 * views supply a null side and never inherit another player's selection.
 */
export function activeLocalOrderId(
  session: IGameSession | null,
  viewer: GameSide | null,
): string | null {
  if (!viewer || !session?.currentState.sequencedTurns) return null;
  const id = getActivePhaseUnitId(session);
  return id && session.currentState.units[id]?.side === viewer ? id : null;
}

// Gate

/**
 * The resolved turn-ownership state the surface renders against.
 */
export interface ITurnOwnership {
  /** The side the local player controls, or `null` if seatless. */
  readonly localSide: GameSide | null;
  /** The side that may act right now, or `null` in a server-only phase. */
  readonly activeSide: GameSide | null;
  /**
   * `true` when the local side is the active side AND the current phase
   * accepts that side's intents — i.e. the surface enables movement /
   * attack / physical controls.
   */
  readonly canAct: boolean;
  /**
   * `true` when the match is live but it is the opponent's turn (or a
   * server-only phase) — the surface shows the passive "waiting for
   * opponent" indicator.
   */
  readonly waitingForOpponent: boolean;
}

/**
 * Compute the turn-ownership gate from the mirror session + the local
 * player's seat side. The single source the `NetworkedGameSurface`
 * reads to decide control enablement and the waiting indicator.
 */
export function deriveTurnOwnership(
  session: IGameSession | null,
  localSide: GameSide | null,
): ITurnOwnership {
  const activeSide = activeSideFromSession(session);
  const isLive = session?.currentState.status === GameStatus.Active;
  const canAct =
    localSide !== null && activeSide !== null && localSide === activeSide;
  return {
    localSide,
    activeSide,
    canAct,
    waitingForOpponent: isLive === true && !canAct,
  };
}
