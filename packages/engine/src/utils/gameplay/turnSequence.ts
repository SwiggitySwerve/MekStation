import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  GamePhase,
  GameSide,
  GameStatus,
  type IGameSession,
  type SideRecord,
} from '@/types/gameplay';

import { initiativeWinner } from './alternatingOrder';
import { battleSides, isFreeForAll } from './battleSides';
import { type D6Roller, defaultD6Roller } from './diceTypes';
import {
  MAX_TIE_REROLLS,
  rollFreeForAllInitiative,
  rollSideInitiative,
} from './freeForAllInitiative';
import {
  createInitiativeOrderSetEvent,
  createInitiativeRolledEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import {
  calculateSideInitiativeModifier,
  hasSideTacticalGeniusInitiativeReroll,
} from './initiativeModifiers';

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

/** More than two sides: the roll fixes the order at once, nobody chooses. */
function recordFreeForAllInitiative<Log extends ICombatLog>(
  session: Log,
  diceRoller: D6Roller,
): Log {
  const { order, sideRolls } = rollFreeForAllInitiative(
    session.currentState,
    diceRoller,
  );
  const [firstMover, secondMover = firstMover] = order;
  const winner = order.at(-1);
  if (!firstMover || !secondMover || !winner)
    throw new Error('No side is left to roll initiative');
  const rollOf = (side: GameSide) =>
    sideRolls.find((each) => each.side === side)?.rolls.at(-1) ?? 0;
  const { turn } = session.currentState;
  const sequence = session.events.length;
  return appendEvent(
    appendEvent(
      session,
      createInitiativeRolledEvent({
        gameId: session.id,
        sequence,
        turn,
        playerRoll: rollOf(GameSide.Player),
        opponentRoll: rollOf(GameSide.Opponent),
        winner,
        movesFirst: firstMover,
        sideRolls,
      }),
    ),
    createInitiativeOrderSetEvent(
      session.id,
      sequence + 1,
      turn,
      winner,
      firstMover,
      order,
    ),
  );
}

/** A session, or the automatic simulator's log of the battle it runs. */
export function rollInitiative<Log extends ICombatLog>(
  session: Log,
  movesFirst?: GameSide,
  diceRoller: D6Roller = defaultD6Roller,
): Log {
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

  if (isFreeForAll(battleSides(session.currentState.units)))
    return recordFreeForAllInitiative(session, diceRoller);

  // Per `add-quick-resolve-monte-carlo`: accept an injectable D6 roller
  // so the Monte Carlo wrapper can drive initiative deterministically
  // from a SeededRandom. Default preserves prior behavior (Math.random).
  const rollFor = (side: GameSide) =>
    rollSideInitiative(session.currentState, side, diceRoller);
  const rolls: SideRecord<number> = {
    [GameSide.Player]: rollFor(GameSide.Player),
    [GameSide.Opponent]: rollFor(GameSide.Opponent),
  };
  const playerModifier = calculateSideInitiativeModifier(
    session.currentState,
    GameSide.Player,
  );
  const opponentModifier = calculateSideInitiativeModifier(
    session.currentState,
    GameSide.Opponent,
  );
  const lead = () =>
    rolls[GameSide.Player] +
    playerModifier -
    (rolls[GameSide.Opponent] + opponentModifier);
  // Tied sides both roll again, keeping their bonuses, until one is ahead
  // (MegaMek 48fcb2f64a1b TurnOrdered.java:512-547). The event records the
  // deciding roll.
  const breakTies = () => {
    for (let tie = 0; tie < MAX_TIE_REROLLS && lead() === 0; tie++) {
      rolls[GameSide.Player] = rollFor(GameSide.Player);
      rolls[GameSide.Opponent] = rollFor(GameSide.Opponent);
    }
  };
  breakTies();

  // A side that is behind and has Tactical Genius rolls its own dice again,
  // once a turn, and the new roll stands (Game.java:813,
  // TurnOrdered.java:498-509). The other side may then answer the same way.
  const rerolled: GameSide[] = [];
  const beforeReroll = { ...rolls };
  for (;;) {
    const behind =
      lead() < 0 ? (GameSide.Player as const) : (GameSide.Opponent as const);
    if (
      lead() === 0 ||
      rerolled.includes(behind) ||
      !hasSideTacticalGeniusInitiativeReroll(session.currentState, behind)
    )
      break;
    if (rerolled.length === 0) Object.assign(beforeReroll, rolls);
    rerolled.push(behind);
    rolls[behind] = rollFor(behind);
    breakTies();
  }
  const playerRoll = rolls[GameSide.Player];
  const opponentRoll = rolls[GameSide.Opponent];
  const playerTotal = playerRoll + playerModifier;
  const opponentTotal = opponentRoll + opponentModifier;

  const winner = initiativeWinner(playerTotal, opponentTotal);
  const actualMovesFirst =
    movesFirst ??
    (winner === GameSide.Player ? GameSide.Opponent : GameSide.Player);

  const sequence = session.events.length;
  const { turn } = session.currentState;
  const [firstReroll, secondReroll] = rerolled;
  const initiativeRolledEvent = createInitiativeRolledEvent(
    session.id,
    sequence,
    turn,
    playerRoll,
    opponentRoll,
    winner,
    actualMovesFirst,
    { playerModifier, opponentModifier },
    firstReroll !== undefined
      ? {
          side: firstReroll,
          secondSide: secondReroll,
          originalPlayerRoll: beforeReroll[GameSide.Player],
          originalOpponentRoll: beforeReroll[GameSide.Opponent],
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
