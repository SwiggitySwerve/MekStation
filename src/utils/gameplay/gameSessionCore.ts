/** @spec openspec/specs/game-session-management/spec.md */
import { v4 as uuidv4 } from 'uuid';

import { stampReplayBvTotal } from '@/replay-library/eventMetadata';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  IEncounterMeta,
  IGameConfig,
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHexTerrain,
  LockState,
} from '@/types/gameplay';

import {
  readBattleOpening,
  battleContinuationRules,
  battleRuleEnabled,
  type IBattleContinuation,
} from './battleOpening';
import { type IC3NetworkState } from './c3Network';
import { type D6Roller, defaultD6Roller } from './diceTypes';
import {
  createAttackLockedEvent,
  createGameCreatedEvent,
  createGameEndedEvent,
  createGameStartedEvent,
  createInitiativeOrderSetEvent,
  createInitiativeRolledEvent,
  createMovementLockedEvent,
  createPhaseChangedEvent,
  createPhysicalAttackLockedEvent,
  createSpottingDeclaredEvent,
} from './gameEvents';
import {
  isTurnBoundary,
  nextPhase as nextPhaseInOrder,
} from './gamePhaseTransitions';
import { getActivePhaseUnitId } from './gameSessionActivation';
import { appendAttackRevealIfReady } from './gameSessionAttackReveal';
export {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import { allUnitsLocked, deriveFoldedState } from './gameState';
import {
  calculateSideInitiativeModifier,
  hasSideTacticalGeniusInitiativeReroll,
} from './initiativeModifiers';
import { isPhaseActivationEligible } from './unitOperability';
export { declareAttack } from './gameSessionCore.attack';
export {
  declareMovement,
  type IDeclareMovementOptions,
} from './gameSessionCore.movement';

export interface ICreateGameSessionOptions {
  readonly developmentBattle?: boolean;
  readonly id?: string;
  readonly createdAt?: string;
  readonly hostPeerId?: string | null;
  readonly guestPeerId?: string | null;
  readonly sideOwners?: Readonly<Record<GameSide, string>> | null;
  /**
   * Per `link-encounters-to-replays` PR 3: optional encounter snapshot
   * stamped onto the GameCreated event payload when the session
   * originated from an encounter launch. Read by the replay-library
   * backfill scan to recover encounter metadata when rebuilding the
   * manifest from disk. Null/omitted for non-encounter callers.
   */
  readonly encounterMeta?: IEncounterMeta;
  /** Existing recorded-BV metadata, shared by quick and encounter launches. */
  readonly quickMeta?: IGameCreatedPayload['quickMeta'];
  readonly hexTerrain?: readonly IHexTerrain[];
  readonly c3Network?: IC3NetworkState;
  readonly groundObjects?: IGameCreatedPayload['groundObjects'];
  readonly minefields?: IGameCreatedPayload['minefields'];
}

export function createGameSession(
  config: IGameConfig,
  units: readonly IGameUnit[],
  options: ICreateGameSessionOptions = {},
): IGameSession {
  const id = options.id ?? uuidv4();
  const now = options.createdAt ?? new Date().toISOString();

  const stamped = stampReplayBvTotal(
    createGameCreatedEvent({
      gameId: id,
      config,
      units,
      developmentBattle: options.developmentBattle,
      encounterMeta: options.encounterMeta,
      hexTerrain: options.hexTerrain,
      c3Network: options.c3Network,
      groundObjects: options.groundObjects,
      minefields: options.minefields,
    }),
    options.quickMeta?.bvTotal,
  );
  const payload = readBattleOpening(stamped.payload as IGameCreatedPayload);
  const createdEvent =
    payload === stamped.payload ? stamped : { ...stamped, payload };
  const events: IGameEvent[] = [createdEvent];
  const currentState = deriveFoldedState(id, events);

  return {
    id,
    matchId: id,
    createdAt: now,
    updatedAt: now,
    config: payload.config,
    units: payload.units,
    events,
    currentState,
    hostPeerId: options.hostPeerId,
    guestPeerId: options.guestPeerId,
    sideOwners: options.sideOwners,
  };
}

/**
 * A read-only display of a log with sealed events left out: sequences may
 * gap, the served opening and config omit the seed, and the state is folded
 * from the verified opening. Never a continuation: resumption still needs
 * the full log, and the served opening cannot be verified again.
 */
export interface IGameSessionDisplay {
  readonly display: true;
  readonly continuation?: never;
}

function withoutSeed(payload: IGameCreatedPayload): IGameCreatedPayload {
  if (!Object.hasOwn(payload.config, 'seed')) return payload;
  const { seed: _seed, ...config } = payload.config;
  return { ...payload, config };
}

function inSequence(
  events: readonly IGameEvent[],
  index: number,
  display: boolean,
): boolean {
  const { sequence } = events[index];
  if (!display || index === 0) return sequence === index;
  return (
    Number.isSafeInteger(sequence) && sequence > events[index - 1].sequence
  );
}

export function hydrateGameSessionFromEvents(
  matchId: string,
  events: readonly IGameEvent[],
  options?:
    | (IBattleContinuation & { readonly display?: never })
    | IGameSessionDisplay,
): IGameSession {
  if (events.length === 0) {
    throw new Error('Match log not found');
  }

  const orderedEvents = [...events].sort((a, b) => a.sequence - b.sequence);
  const createdEvent = orderedEvents[0];
  if (createdEvent.type !== GameEventType.GameCreated) {
    throw new Error('Match log not found');
  }

  const original = createdEvent.payload as IGameCreatedPayload;
  const payload = readBattleOpening(original);
  if (
    orderedEvents.some(
      (event, index) => index > 0 && event.type === GameEventType.GameCreated,
    )
  )
    throw new Error('Duplicate battle opening');
  const development = battleRuleEnabled(payload, 'recordedHouseRules');
  const display = options !== undefined && 'display' in options;
  if (
    display &&
    (!development || options.display !== true || 'continuation' in options)
  )
    throw new Error('Invalid display mode for battle log');
  if (development) {
    if (
      !matchId ||
      events.some(
        (event, index) =>
          event.gameId !== matchId || !inSequence(events, index, display),
      )
    )
      throw new Error('Invalid development battle identity or sequence');
    orderedEvents[0] = { ...createdEvent, payload };
  }
  const lastEvent = orderedEvents[orderedEvents.length - 1];
  const currentState = deriveFoldedState(
    matchId,
    orderedEvents,
    options?.continuation
      ? battleContinuationRules(payload, options.verifiedSource)
      : undefined,
  );
  // The display gets its own array, so its state is never the stamped fold
  // of the served log and an append cannot continue from it.
  const served = display ? withoutSeed(payload) : payload;

  return {
    id: matchId,
    matchId,
    createdAt: createdEvent.timestamp,
    updatedAt: lastEvent.timestamp,
    config: served.config,
    units: payload.units,
    events: display
      ? [{ ...orderedEvents[0], payload: served }, ...orderedEvents.slice(1)]
      : orderedEvents,
    currentState,
  };
}

export function startGame(
  session: IGameSession,
  firstSide: GameSide,
): IGameSession {
  if (session.currentState.status !== GameStatus.Setup) {
    throw new Error('Game is not in setup state');
  }

  const sequence = session.events.length;
  const event = createGameStartedEvent(session.id, sequence, firstSide);
  return appendEvent(session, event);
}

export function endGame(
  session: IGameSession,
  winner: GameSide | 'draw',
  reason: 'destruction' | 'concede' | 'turn_limit' | 'objective' | 'aborted',
): IGameSession {
  if (session.currentState.status !== GameStatus.Active) {
    throw new Error('Game is not active');
  }

  const { turn, phase } = session.currentState;
  const sequence = session.events.length;
  const event = createGameEndedEvent(
    session.id,
    sequence,
    turn,
    phase,
    winner,
    reason,
  );

  return appendEvent(session, event);
}

export { appendEvent } from './gameSessionEvents';

export function getEventsForTurn(
  session: IGameSession,
  turn: number,
): readonly IGameEvent[] {
  return session.events.filter((event) => event.turn === turn);
}

export function getEventsForPhase(
  session: IGameSession,
  turn: number,
  phase: GamePhase,
): readonly IGameEvent[] {
  return session.events.filter(
    (event) => event.turn === turn && event.phase === phase,
  );
}

export function getNextPhase(currentPhase: GamePhase): GamePhase {
  return nextPhaseInOrder(currentPhase);
}

export function advancePhase(session: IGameSession): IGameSession {
  const { phase, turn } = session.currentState;
  const nextPhase = getNextPhase(phase);
  const nextTurn = isTurnBoundary(phase, nextPhase) ? turn + 1 : turn;

  const sequence = session.events.length;
  const event = createPhaseChangedEvent(
    session.id,
    sequence,
    nextTurn,
    phase,
    nextPhase,
  );

  return appendEvent(session, event);
}

export function canAdvancePhase(session: IGameSession): boolean {
  const { phase, status } = session.currentState;

  if (status !== GameStatus.Active) {
    return false;
  }

  if (
    phase === GamePhase.Movement ||
    phase === GamePhase.WeaponAttack ||
    phase === GamePhase.PhysicalAttack
  ) {
    return allUnitsLocked(session.currentState);
  }

  return true;
}

export function roll2d6(diceRoller: D6Roller = defaultD6Roller): number {
  return diceRoller() + diceRoller();
}

export interface IInitiativeRollOptions {
  readonly tacticalGeniusRerollSide?: GameSide;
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
  const playerTotal = playerRoll + playerModifier;
  const opponentTotal = opponentRoll + opponentModifier;

  let winner: GameSide;
  if (playerTotal > opponentTotal) {
    winner = GameSide.Player;
  } else if (opponentTotal > playerTotal) {
    winner = GameSide.Opponent;
  } else {
    winner = GameSide.Player;
  }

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

export function lockMovement(
  session: IGameSession,
  unitId: string,
): IGameSession {
  if (session.currentState.phase !== GamePhase.Movement) {
    throw new Error('Not in movement phase');
  }

  const sequence = session.events.length;
  const { turn } = session.currentState;
  const event = createMovementLockedEvent(session.id, sequence, turn, unitId);

  return appendEvent(session, event);
}

// Firing arc is intentionally NOT a parameter here. It's computed at
// resolve time from current attacker/target positions so facing changes
// between declaration and resolution don't corrupt hit-location selection.
// (Per wire-firing-arc-resolution; previously `_firingArc` was accepted
// and silently discarded.)
export function lockAttack(
  session: IGameSession,
  unitId: string,
): IGameSession {
  if (session.currentState.phase !== GamePhase.WeaponAttack) {
    throw new Error('Not in weapon attack phase');
  }

  const sequence = session.events.length;
  const { turn } = session.currentState;
  const event = createAttackLockedEvent(session.id, sequence, turn, unitId);

  return appendAttackRevealIfReady(appendEvent(session, event), unitId);
}

function canCompletePhysicalAttack(
  session: IGameSession,
  unitId: string,
): boolean {
  if (session.currentState.phase !== GamePhase.PhysicalAttack) return false;

  const unit = session.currentState.units[unitId];
  if (
    !isPhaseActivationEligible(unit) ||
    (unit.lockState !== LockState.Pending &&
      unit.lockState !== LockState.Planning)
  ) {
    return false;
  }

  const activeUnitId = getActivePhaseUnitId(session);
  return activeUnitId === unitId;
}

export function canActInPhysicalAttack(
  session: IGameSession,
  unitId: string,
): boolean {
  return (
    canCompletePhysicalAttack(session, unitId) &&
    !session.currentState.units[unitId]!.isWithdrawing
  );
}

export function lockPhysicalAttack(
  session: IGameSession,
  unitId: string,
): IGameSession {
  if (!canCompletePhysicalAttack(session, unitId)) return session;

  const sequence = session.events.length;
  const { turn } = session.currentState;
  return appendEvent(
    session,
    createPhysicalAttackLockedEvent(session.id, sequence, turn, unitId),
  );
}

function assertCanRequestSpot(
  session: IGameSession,
  unitId: string,
  targetId: string,
): void {
  if (session.currentState.status !== GameStatus.Active) {
    throw new Error('Game is not active');
  }
  if (session.currentState.phase !== GamePhase.WeaponAttack) {
    throw new Error('Not in weapon attack phase');
  }

  const unit = session.currentState.units[unitId];
  if (!unit) {
    throw new Error(`Unit ${unitId} not found`);
  }
  if (unit.destroyed || unit.hasRetreated || unit.hasEjected) {
    throw new Error(`Unit ${unitId} is not active`);
  }
  if (unit.shutdown || !unit.pilotConscious) {
    throw new Error(`Unit ${unitId} cannot spot`);
  }
  if (unit.sprintedThisTurn || unit.isEvading) {
    throw new Error(`Unit ${unitId} cannot spot after sprinting or evading`);
  }
  if (unit.isSpotting) {
    throw new Error(`Unit ${unitId} is already spotting`);
  }

  const target = session.currentState.units[targetId];
  if (!target) {
    throw new Error(`Target unit ${targetId} not found`);
  }
  if (target.destroyed || target.hasRetreated || target.hasEjected) {
    throw new Error(`Target unit ${targetId} is not targetable`);
  }
  if (target.side === unit.side) {
    throw new Error('Cannot spot a friendly target');
  }
}

export function requestSpot(
  session: IGameSession,
  unitId: string,
  targetId: string,
): IGameSession {
  assertCanRequestSpot(session, unitId, targetId);

  const sequence = session.events.length;
  const { turn } = session.currentState;
  const event = createSpottingDeclaredEvent(
    session.id,
    sequence,
    turn,
    unitId,
    targetId,
  );

  return appendEvent(session, event);
}
