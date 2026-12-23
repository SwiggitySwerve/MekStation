/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import {
  GamePhase,
  GameSide,
  GameStatus,
  type IGameSession,
} from '@/types/gameplay';

import { initiativeWinner } from './alternatingOrder';
import { type D6Roller, defaultD6Roller } from './diceTypes';
import {
  createInitiativeOrderSetEvent,
  createInitiativeRolledEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import {
  calculateSideInitiativeModifier,
  hasSideTacticalGeniusInitiativeReroll,
} from './initiativeModifiers';

/** Ends the rerolls when a roller can only tie (TurnOrdered.java:411). */
const MAX_TIE_REROLLS = 100;

export function roll2d6(diceRoller: D6Roller = defaultD6Roller): number {
  return diceRoller() + diceRoller();
}

export interface IInitiativeRollOptions {
  readonly tacticalGeniusRerollSide?: GameSide;
}

/** Winner awaiting a choice. A roll alone never fixes the order in a live turn. */
export function pendingInitiativeWinner({
  currentState: state,
}: Pick<IGameSession, 'currentState'>): GameSide | null {
  return state.sequencedTurns &&
    state.status === GameStatus.Active &&
    state.phase === GamePhase.Initiative &&
    !state.firstMover
    ? (state.initiativeWinner ?? null)
    : null;
}

export function chooseFirstMover(
  session: IGameSession,
  actorSide: GameSide,
  firstSide: GameSide,
): IGameSession {
  const winner = pendingInitiativeWinner(session);
  if (!winner || actorSide !== winner)
    throw new Error('Only the pending initiative winner can choose the order');
  if (firstSide !== GameSide.Player && firstSide !== GameSide.Opponent)
    throw new Error('Unknown first side');
  return appendEvent(
    session,
    createInitiativeOrderSetEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      winner,
      firstSide,
    ),
  );
}

export function rollInitiative(
  session: IGameSession,
  movesFirst?: GameSide,
  diceRoller: D6Roller = defaultD6Roller,
  options: IInitiativeRollOptions = {},
): IGameSession {
  if (session.currentState.phase !== GamePhase.Initiative) {
    throw new Error('Not in initiative phase');
  }
  if (session.currentState.sequencedTurns) {
    if (session.currentState.status !== GameStatus.Active)
      throw new Error('Game is not active');
    if (session.currentState.initiativeWinner)
      throw new Error('Initiative already rolled');
    if (movesFirst !== undefined)
      throw new Error('Roll initiative before choosing a side');
  }

  // Per `add-quick-resolve-monte-carlo`: accept an injectable D6 roller
  // so the Monte Carlo wrapper can drive initiative deterministically
  // from a SeededRandom. Default preserves prior behavior (Math.random).
  const initialPlayerRoll = roll2d6(diceRoller);
  const initialOpponentRoll = roll2d6(diceRoller);
  let playerRoll = initialPlayerRoll;
  let opponentRoll = initialOpponentRoll;
  const tacticalGeniusRerollSide =
    options.tacticalGeniusRerollSide &&
    hasSideTacticalGeniusInitiativeReroll(
      session.currentState,
      options.tacticalGeniusRerollSide,
    )
      ? options.tacticalGeniusRerollSide
      : undefined;

  if (tacticalGeniusRerollSide === GameSide.Player) {
    playerRoll = roll2d6(diceRoller);
  } else if (tacticalGeniusRerollSide === GameSide.Opponent) {
    opponentRoll = roll2d6(diceRoller);
  }
  const playerModifier = calculateSideInitiativeModifier(
    session.currentState,
    GameSide.Player,
  );
  const opponentModifier = calculateSideInitiativeModifier(
    session.currentState,
    GameSide.Opponent,
  );
  // Tied sides both roll again, keeping their bonuses, until one is ahead
  // (MegaMek 48fcb2f64a1b TurnOrdered.java:512-547). The event records the
  // deciding roll.
  for (
    let tie = 0;
    tie < MAX_TIE_REROLLS &&
    playerRoll + playerModifier === opponentRoll + opponentModifier;
    tie++
  ) {
    playerRoll = roll2d6(diceRoller);
    opponentRoll = roll2d6(diceRoller);
  }
  const playerTotal = playerRoll + playerModifier;
  const opponentTotal = opponentRoll + opponentModifier;

  const winner = initiativeWinner(playerTotal, opponentTotal);
  const actualMovesFirst =
    movesFirst ??
    (winner === GameSide.Player ? GameSide.Opponent : GameSide.Player);

  const sequence = session.events.length;
  const { turn } = session.currentState;
  const initiativeRolledEvent = createInitiativeRolledEvent(
    session.id,
    sequence,
    turn,
    playerRoll,
    opponentRoll,
    winner,
    actualMovesFirst,
    { playerModifier, opponentModifier },
    tacticalGeniusRerollSide
      ? {
          side: tacticalGeniusRerollSide,
          originalPlayerRoll: initialPlayerRoll,
          originalOpponentRoll: initialOpponentRoll,
        }
      : undefined,
  );
  if (session.currentState.sequencedTurns)
    return appendEvent(session, initiativeRolledEvent);
  const initiativeOrderSetEvent = createInitiativeOrderSetEvent(
    session.id,
    sequence + 1,
    turn,
    winner,
    actualMovesFirst,
  );

  return appendEvent(
    appendEvent(session, initiativeRolledEvent),
    initiativeOrderSetEvent,
  );
}
