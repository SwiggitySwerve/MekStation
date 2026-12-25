import { stampReplayBvTotal } from '@/lib/replay-library/eventMetadata';
import {
  GameEventType,
  GamePhase,
  type GameSide,
  GameStatus,
  type IEncounterMeta,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IGameUnit,
  type IHexGrid,
  type IHexTerrain,
  LockState,
  type SideRecord,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';
import { generateUUID } from '@/utils/uuid';

import type { IC3NetworkState } from './c3Network';
import type { PhysicalAttackType } from './physicalAttacks/types';

import { swarmHostId } from './battlearmor/swarm';
import {
  invalidBattleEventIndex,
  readBattleOpening,
  battleContinuationRules,
  battleRuleEnabled,
  type IBattleContinuation,
} from './battleOpening';
import { demolitionSitsOutPhase } from './demolitionState';
import { choosesGhostTarget } from './electronicWarfare/ghostTargets';
import {
  createAttackLockedEvent,
  createGameCreatedEvent,
  createGameEndedEvent,
  createGameStartedEvent,
  createMovementLockedEvent,
  createPhaseChangedEvent,
  createPhysicalAttackLockedEvent,
  createSpottingDeclaredEvent,
} from './gameEvents';
import {
  isTurnBoundary,
  nextPhase as nextPhaseInOrder,
} from './gamePhaseTransitions';
import {
  assertActiveUnit,
  getActivePhaseUnitId,
} from './gameSessionActivation';
import { appendAttackRevealIfReady } from './gameSessionAttackReveal';
import { projectRevealedLocks } from './gameSessionBroadcast';
import { vehiclesSweepingINarcPods } from './iNarcPodSweep';
import { phaseOfMeleeOrder } from './physicalTiming';
import { spotRefusal } from './spotRefusal';
import {
  mayOrderTurretJamCleared,
  turretJamClearedEvent,
} from './vehicleTurretLifecycle';
import {
  clearableWeaponJams,
  mayOrderWeaponJamCleared,
  weaponJamClearedEvent,
} from './vehicleWeaponJam';
export {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import { allUnitsLocked, deriveFoldedState } from './gameState';
import { markNotFolded } from './gameState/foldRevision';
import { passGhostTargets } from './ghostTargetOrders';
import { isPhaseActivationEligible } from './unitOperability';
export { declareAttack } from './gameSessionCore.attack';
export {
  declareMovement,
  lockMovementUnlessMovingOn,
  type IDeclareMovementOptions,
} from './gameSessionCore.movement';

export interface ICreateGameSessionOptions {
  /** Explicit at a live launch. Recovery reads the recorded producer. */
  readonly sequencedTurns?: boolean;
  readonly id?: string;
  readonly createdAt?: string;
  readonly hostPeerId?: string | null;
  readonly guestPeerId?: string | null;
  readonly sideOwners?: Readonly<SideRecord<string>> | null;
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
  readonly objectives?: IGameCreatedPayload['objectives'];
  readonly mission?: IGameCreatedPayload['mission'];
}

export function createGameSession(
  config: IGameConfig,
  units: readonly IGameUnit[],
  options: ICreateGameSessionOptions = {},
): IGameSession {
  const id = options.id ?? generateUUID();
  const now = options.createdAt ?? new Date().toISOString();

  const stamped = stampReplayBvTotal(
    createGameCreatedEvent({
      gameId: id,
      sequencedTurns: options.sequencedTurns,
      config,
      units,
      encounterMeta: options.encounterMeta,
      hexTerrain: options.hexTerrain,
      c3Network: options.c3Network,
      groundObjects: options.groundObjects,
      minefields: options.minefields,
      objectives: options.objectives,
      mission: options.mission,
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

/** A broadcast can deliver a sealed declaration after its public lock. */
interface IGameSessionMirror {
  readonly mirror: true;
  readonly display?: true;
  readonly continuation?: never;
}

/**
 * What one side knows of a battle with hidden information. The events are only
 * those it is shown and do not fold to its state: the server composed that.
 * An append is refused, because a new fold would lose it.
 */
interface IGameSessionView {
  readonly view: IGameState;
  readonly mirror?: never;
  readonly display?: never;
  readonly continuation?: never;
}

function withoutSeed(payload: IGameCreatedPayload): IGameCreatedPayload {
  if (!Object.hasOwn(payload.config, 'seed')) return payload;
  const { seed: _seed, ...config } = payload.config;
  return { ...payload, config };
}

export function hydrateGameSessionFromEvents(
  matchId: string,
  events: readonly IGameEvent[],
  options?:
    | (IBattleContinuation & {
        readonly display?: never;
        readonly mirror?: never;
      })
    | IGameSessionDisplay
    | IGameSessionMirror
    | IGameSessionView,
): IGameSession {
  if (events.length === 0) {
    throw new Error('Match log not found');
  }

  const orderedEvents = [...events].sort((a, b) => a.sequence - b.sequence);
  const createdEvent = itemAt(orderedEvents, 0);
  if (createdEvent.type !== GameEventType.GameCreated) {
    throw new Error('Match log not found');
  }

  const original = createdEvent.payload as IGameCreatedPayload;
  const view = options && 'view' in options ? options.view : undefined;
  if (view) markNotFolded(view);
  // A view's opening leaves out the seed, so nothing can verify it.
  const payload = view ? original : readBattleOpening(original);
  if (
    orderedEvents.some(
      (event, index) => index > 0 && event.type === GameEventType.GameCreated,
    )
  )
    throw new Error('Duplicate battle opening');
  const recorded = !view && battleRuleEnabled(payload, 'recordedHouseRules');
  const mirror = options !== undefined && 'mirror' in options;
  if (mirror && (options.mirror !== true || 'continuation' in options))
    throw new Error('Invalid mirror mode for battle log');
  const display = options !== undefined && 'display' in options;
  if (
    display &&
    (!recorded || options.display !== true || 'continuation' in options)
  )
    throw new Error('Invalid display mode for battle log');
  if (recorded) {
    if (invalidBattleEventIndex(matchId, events, display) !== -1)
      throw new Error('Invalid recorded battle identity or sequence');
    orderedEvents[0] = { ...createdEvent, payload };
  }
  const lastEvent = itemAt(orderedEvents, orderedEvents.length - 1);
  const currentState =
    view ??
    deriveFoldedState(
      matchId,
      orderedEvents,
      options?.continuation
        ? battleContinuationRules(payload, options.verifiedSource)
        : undefined,
    );
  // The display gets its own array, so its state is never the stamped fold
  // of the served log and an append cannot continue from it.
  const served = display ? withoutSeed(payload) : payload;

  const session: IGameSession = {
    id: matchId,
    matchId,
    createdAt: createdEvent.timestamp,
    updatedAt: lastEvent.timestamp,
    config: served.config,
    units: payload.units,
    events: display
      ? [
          { ...itemAt(orderedEvents, 0), payload: served },
          ...orderedEvents.slice(1),
        ]
      : orderedEvents,
    currentState,
  };
  // Only delivery order can require a read-only projection. The authoritative
  // replay and continuation paths always return the original stamped fold.
  return mirror
    ? { ...session, currentState: projectRevealedLocks(session) }
    : session;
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
  if (session.currentState.sequencedTurns && !canAdvancePhase(session)) {
    throw new Error(
      phase === GamePhase.Initiative
        ? 'Roll initiative and choose the order first'
        : 'Unit activations pending',
    );
  }
  const nextPhase = nextPhaseInOrder(phase, session);
  const startsTurn = isTurnBoundary(phase, nextPhase);
  const nextTurn = startsTurn ? turn + 1 : turn;

  const sequence = session.events.length;
  const event = createPhaseChangedEvent(
    session.id,
    sequence,
    nextTurn,
    phase,
    nextPhase,
    startsTurn
      ? vehiclesSweepingINarcPods(session.currentState, session.events, turn)
      : [],
    Object.values(session.currentState.units)
      .filter((unit) => demolitionSitsOutPhase(unit, nextPhase))
      .map(({ id }) => id),
  );

  const advanced = appendEvent(session, event);
  if (!startsTurn) return advanced;
  return torsoResetEvents(
    advanced.currentState,
    session.id,
    advanced.events.length,
  ).reduce(appendEvent, advanced);
}

export function canAdvancePhase(session: IGameSession): boolean {
  const { phase, status } = session.currentState;

  if (status !== GameStatus.Active) {
    return false;
  }

  if (session.currentState.sequencedTurns && phase === GamePhase.Initiative) {
    return (
      !!session.currentState.initiativeWinner &&
      !!session.currentState.firstMover
    );
  }

  if (
    phase === GamePhase.Movement ||
    phase === GamePhase.WeaponAttack ||
    phase === GamePhase.PhysicalAttack
  ) {
    return session.currentState.sequencedTurns
      ? getActivePhaseUnitId(session) === null
      : allUnitsLocked(session.currentState);
  }

  return true;
}

export { roll2d6 } from './freeForAllInitiative';
export { rollInitiative } from './turnSequence';
import { torsoResetEvents } from './gameSessionTorsoTwist';

export function lockMovement(
  session: IGameSession,
  unitId: string,
): IGameSession {
  if (session.currentState.phase !== GamePhase.Movement) {
    throw new Error('Not in movement phase');
  }

  const sequence = session.events.length;
  const { turn } = session.currentState;
  assertActiveUnit(session, unitId);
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
  clearTurretJam = false,
  clearedWeaponJam?: string,
): IGameSession {
  if (session.currentState.phase !== GamePhase.WeaponAttack) {
    throw new Error('Not in weapon attack phase');
  }

  const sequence = session.events.length;
  const { turn } = session.currentState;
  assertActiveUnit(session, unitId);
  const event = clearedWeaponJam
    ? weaponJamClearedEvent(
        session.id,
        sequence,
        turn,
        unitId,
        clearedWeaponJam,
      )
    : (clearTurretJam ? turretJamClearedEvent : createAttackLockedEvent)(
        session.id,
        sequence,
        turn,
        unitId,
      );

  return appendAttackRevealIfReady(appendEvent(session, event), unitId);
}

/** A computer unit that fires nothing clears a jam, turret first. */
export function lockHeldFire(
  session: IGameSession,
  unitId: string,
): IGameSession {
  if (mayOrderTurretJamCleared(session, unitId))
    return lockAttack(session, unitId, true);
  const unit = entryAt(session.currentState.units, unitId);
  const gun = clearableWeaponJams(unit).find((id) =>
    mayOrderWeaponJamCleared(session, unitId, id),
  );
  return lockAttack(session, unitId, false, gun);
}

function canCompleteAttack(
  session: IGameSession,
  unitId: string,
  phase: GamePhase,
): boolean {
  if (session.currentState.phase !== phase) return false;

  const unit = session.currentState.units[unitId];
  if (
    !isPhaseActivationEligible(unit, phase) ||
    (unit.lockState !== LockState.Pending &&
      unit.lockState !== LockState.Planning)
  ) {
    return false;
  }

  const activeUnitId = getActivePhaseUnitId(session);
  return activeUnitId === unitId;
}

/**
 * Whether it is the unit's turn to give a melee order, or one of this type. A
 * withdrawing unit may not, but a swarming squad may still let go.
 */
export function canActInPhysicalAttack(
  session: IGameSession,
  unitId: string,
  type?: PhysicalAttackType,
): boolean {
  const inTurn = canCompleteAttack(
    session,
    unitId,
    type ? phaseOfMeleeOrder(type) : GamePhase.PhysicalAttack,
  );
  if (!inTurn) return false;
  const unit = session.currentState.units[unitId]!;
  return !unit.isWithdrawing || swarmHostId(unit) !== undefined;
}

export function lockPhysicalAttack(
  session: IGameSession,
  unitId: string,
): IGameSession {
  if (!canCompleteAttack(session, unitId, GamePhase.PhysicalAttack)) {
    return session;
  }

  const sequence = session.events.length;
  const { turn } = session.currentState;
  return appendEvent(
    session,
    createPhysicalAttackLockedEvent(session.id, sequence, turn, unitId),
  );
}

export function passPhaseActivation(
  session: IGameSession,
  unitId: string,
): IGameSession {
  assertActiveUnit(session, unitId, { namesGhostTarget: true });
  // A pass before anyone fires only does without ghost targets.
  if (choosesGhostTarget(session, unitId))
    return passGhostTargets(session, unitId);
  switch (session.currentState.phase) {
    case GamePhase.Movement:
      return lockMovement(session, unitId);
    case GamePhase.WeaponAttack:
      return lockAttack(session, unitId);
    case GamePhase.PhysicalAttack:
      return lockPhysicalAttack(session, unitId);
    default:
      throw new Error('No activation to pass');
  }
}

export function requestSpot(
  session: IGameSession,
  unitId: string,
  targetId: string,
  grid?: IHexGrid | null,
): IGameSession {
  const refusal = spotRefusal(session, unitId, targetId, grid);
  if (refusal) throw new Error(refusal);
  assertActiveUnit(session, unitId);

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
