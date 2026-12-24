import {
  GameSide,
  GameStatus,
  type IGameConfig,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
  LockState,
} from '@/types/gameplay';
import { HISTORICAL_RANGED_RULES } from '@/types/gameplay/HouseRules';
import { evaluateObjectiveOutcome } from '@/utils/gameplay/objectives/objectiveEngine';
import {
  hasReachedTurnLimit,
  resolveTurnLimitWinner,
} from '@/utils/gameplay/turnLimitOutcome';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { itemAt } from '@/utils/indexed';

import { swarmSitsOutPhase } from '../battlearmor/swarm';
import { chainWhipSitsOutPhase } from '../chainWhipHold';
import { demolitionSitsOutPhase } from '../demolitionState';
import { applyEvent } from './eventDispatch';
import {
  foldRevisionMatches,
  readFoldRevision,
  stampFoldRevision,
} from './foldRevision';
import {
  createInitialGameState,
  createInitialUnitState,
} from './initialization';
import { hasReinforcementsComing } from './reinforcementState';

export { applyEvent };

export function deriveState(
  gameId: string,
  events: readonly IGameEvent[],
): IGameState {
  let state = createInitialGameState(gameId);

  for (const event of events) {
    state = applyEvent(state, event);
  }

  return state;
}

/** A log and the state a caller holds for it; a game session is one. */
export interface IHeldFold {
  readonly events: readonly IGameEvent[];
  readonly currentState: IGameState;
}

/**
 * The fold of `events` continued from `held`, or null when `held` is not
 * proven to be the fold of a prefix of them: its state must carry the stamp of
 * its own log, and that log must be the very same event objects. Rules that
 * came from an archive's provenance are attached after a full fold, so a
 * state carrying them is never continued.
 */
function foldFromHeld(
  held: IHeldFold,
  gameId: string,
  events: readonly IGameEvent[],
  continuationRules: IGameState['rangedRules'],
): IGameState | null {
  const { events: prefix, currentState } = held;
  const revision = readFoldRevision(currentState);
  if (
    revision === undefined ||
    !foldRevisionMatches(revision, prefix) ||
    prefix.length === 0 ||
    prefix.length > events.length ||
    currentState.gameId !== gameId ||
    currentState.rangedRules !== continuationRules ||
    continuationRules === HISTORICAL_RANGED_RULES ||
    prefix.some((event, index) => event !== events[index])
  ) {
    return null;
  }
  let state = currentState;
  for (let index = prefix.length; index < events.length; index++) {
    state = applyEvent(state, itemAt(events, index));
  }
  // The held state keeps its own stamp.
  return state === currentState ? { ...state } : state;
}

/**
 * deriveState, stamped with the events array it was folded from (and that
 * array's last event), for a session's `currentState`: appendEvent then folds
 * onto it incrementally, and refuses it once it is out of step with its log.
 * `held` may offer a session whose log is a prefix of `events`: only the rest
 * is then folded, onto its state (`foldFromHeld`). The result is the same.
 */
export function deriveFoldedState(
  gameId: string,
  events: readonly IGameEvent[],
  continuationRules?: IGameState['rangedRules'],
  held?: IHeldFold,
): IGameState {
  const folded =
    (held && foldFromHeld(held, gameId, events, continuationRules)) ??
    deriveState(gameId, events);
  // Archive provenance can supply historical behavior without writing
  // those inferred values into the opening or changing recorded results.
  // Only the in-process reference survives a refold. Serialized lookalikes
  // need fresh source verification at the continuation boundary.
  const state =
    continuationRules === HISTORICAL_RANGED_RULES && !folded.rangedRules
      ? { ...folded, rangedRules: continuationRules }
      : folded;
  stampFoldRevision(state, events);
  return state;
}

export function deriveStateAtSequence(
  gameId: string,
  events: readonly IGameEvent[],
  sequence: number,
): IGameState {
  const eventsUpTo = events.filter((event) => event.sequence <= sequence);
  return deriveState(gameId, eventsUpTo);
}

export function deriveStateAtTurn(
  gameId: string,
  events: readonly IGameEvent[],
  turn: number,
): IGameState {
  const eventsUpTo = events.filter((event) => event.turn <= turn);
  return deriveState(gameId, eventsUpTo);
}

export function getActiveUnits(
  state: IGameState,
  side: GameSide,
): readonly IUnitGameState[] {
  return Object.values(state.units).filter(
    (unit) => unit.side === side && getUnitOperability(unit).canAct,
  );
}

export function getUnitsAwaitingAction(
  state: IGameState,
): readonly IUnitGameState[] {
  return Object.values(state.units).filter(
    (unit) =>
      getUnitOperability(unit).canAct && unit.lockState === LockState.Pending,
  );
}

export function allUnitsLocked(state: IGameState): boolean {
  const activeUnits = Object.values(state.units).filter(
    (unit) =>
      getUnitOperability(unit).canAct &&
      !swarmSitsOutPhase(unit, state.phase) &&
      !demolitionSitsOutPhase(unit, state.phase) &&
      !chainWhipSitsOutPhase(unit, state.phase),
  );

  return activeUnits.every(
    (unit) =>
      unit.lockState === LockState.Locked ||
      unit.lockState === LockState.Revealed ||
      unit.lockState === LockState.Resolved,
  );
}

export function isGameOver(state: IGameState): boolean {
  return (
    state.status === GameStatus.Completed ||
    state.status === GameStatus.Abandoned
  );
}

function getSurvivingUnitsForSide(
  state: IGameState,
  side: GameSide,
): readonly IUnitGameState[] {
  // Per `add-bot-retreat-behavior` § 7.4: a unit that has emitted
  // `UnitRetreated` (i.e., crossed a map edge during retreat) is
  // considered withdrawn and SHALL NOT count toward its side's
  // remaining-unit total — even though `destroyed` stays false so that
  // post-battle summaries can distinguish withdrawal from combat loss.
  // `onField` is the shared "still in the fight" read (not destroyed,
  // retreated or ejected). The engine winner check
  // (`GameEngine.determineWinnerFromState`) and the outcome calculator
  // (`GameOutcomeCalculator`) count survivors with the same one.
  return Object.values(state.units).filter(
    (unit) => getUnitOperability(unit).onField && unit.side === side,
  );
}

function countSurvivingUnits(state: IGameState, side: GameSide): number {
  return getSurvivingUnitsForSide(state, side).length;
}

function isSideEliminated(state: IGameState, side: GameSide): boolean {
  return (
    countSurvivingUnits(state, side) === 0 &&
    !hasReinforcementsComing(state, side)
  );
}

export function checkVictoryConditions(
  state: IGameState,
  config: IGameConfig,
): GameSide | 'draw' | null {
  // The objective evaluator is consulted FIRST. When it decides a scenario
  // (Capture / Defend / Breakthrough — and a markerless map routed
  // through `destroy`) its outcome takes precedence over the
  // turn-limit draw below. `null` means undecided → fall through to
  // the destruction / turn-limit path so markerless scenarios still
  // end on elimination exactly as before.
  const objectiveOutcome = evaluateObjectiveOutcome(state, config.turnLimit);
  if (objectiveOutcome !== null) {
    return objectiveOutcome.winningSide;
  }

  const playerEliminated = isSideEliminated(state, GameSide.Player);
  const opponentEliminated = isSideEliminated(state, GameSide.Opponent);

  if (playerEliminated && opponentEliminated) {
    return 'draw';
  }

  if (playerEliminated) {
    return GameSide.Opponent;
  }

  if (opponentEliminated) {
    return GameSide.Player;
  }

  if (hasReachedTurnLimit(state, config.turnLimit, 'after')) {
    return resolveTurnLimitWinner(state);
  }

  return null;
}

export { createInitialGameState, createInitialUnitState };
