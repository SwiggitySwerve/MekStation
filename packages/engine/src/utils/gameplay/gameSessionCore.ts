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
  type IGameUnit,
  type IHexGrid,
  type IHexTerrain,
  LockState,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';
import { generateUUID } from '@/utils/uuid';

import type { IC3NetworkState } from './c3Network';

import {
  invalidBattleEventIndex,
  readBattleOpening,
  battleContinuationRules,
  battleRuleEnabled,
  type IBattleContinuation,
} from './battleOpening';
import { sessionAttackLineOfSight } from './combatProjection.los';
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
import { effectiveSessionGrid } from './sessionTerrain';
import {
  mayOrderTurretJamCleared,
  turretJamClearedEvent,
} from './vehicleTurretLifecycle';
import {
  clearableWeaponJams,
  mayOrderWeaponJamCleared,
  weaponJamClearedEvent,
} from './vehicleWeaponJam';
import { isWithinSensorRange } from './visibility';
export {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import { allUnitsLocked, deriveFoldedState } from './gameState';
import { isPhaseActivationEligible } from './unitOperability';
export { declareAttack } from './gameSessionCore.attack';
export {
  declareMovement,
  type IDeclareMovementOptions,
} from './gameSessionCore.movement';

export interface ICreateGameSessionOptions {
  /** Explicit at a live launch. Recovery reads the recorded producer. */
  readonly sequencedTurns?: boolean;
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
    | IGameSessionMirror,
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
  const payload = readBattleOpening(original);
  if (
    orderedEvents.some(
      (event, index) => index > 0 && event.type === GameEventType.GameCreated,
    )
  )
    throw new Error('Duplicate battle opening');
  const recorded = battleRuleEnabled(payload, 'recordedHouseRules');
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

export { roll2d6, rollInitiative } from './turnSequence';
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

function canCompletePhysicalAttack(
  session: IGameSession,
  unitId: string,
): boolean {
  if (session.currentState.phase !== GamePhase.PhysicalAttack) return false;

  const unit = session.currentState.units[unitId];
  if (
    !isPhaseActivationEligible(unit, GamePhase.PhysicalAttack) ||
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

export function passPhaseActivation(
  session: IGameSession,
  unitId: string,
): IGameSession {
  assertActiveUnit(session, unitId);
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

/**
 * Why the unit may not spot the target now, in the player's words, or null.
 * With no target yet, only the unit itself is judged. The spotter must see the
 * target (FiringDisplay.java:1871-1888), in fog also within its own sensor
 * range; without `grid` the board is the one the battle recorded, and an older
 * battle that recorded none is not judged by sight. Spotting leaves the
 * unit free to fire (MegaMek 48fcb2f64a1b, TWGameManager.java:10434-10437);
 * its own attacks then pay +1 (ComputeAttackerToHitMods.java:213-218).
 */
export function spotRefusal(
  session: IGameSession,
  unitId: string,
  targetId: string | null,
  grid?: IHexGrid | null,
): string | null {
  const { status, phase, units } = session.currentState;
  if (status !== GameStatus.Active) return 'The battle is not running.';
  if (phase !== GamePhase.WeaponAttack) {
    return 'Units spot in the weapon attack phase.';
  }
  const unit = units[unitId];
  if (!unit || unit.destroyed || unit.hasRetreated || unit.hasEjected) {
    return 'This unit is out of the battle.';
  }
  if (unit.shutdown || !unit.pilotConscious) return 'This unit cannot spot.';
  if (unit.sprintedThisTurn || unit.isEvading) {
    return 'This unit cannot spot after sprinting or evading.';
  }
  if (unit.isSpotting) return 'This unit is already spotting.';
  if (targetId === null) return null;

  const target = units[targetId];
  if (!target || target.destroyed || target.hasRetreated || target.hasEjected) {
    return 'That target is out of the battle.';
  }
  if (target.side === unit.side) return 'Cannot spot a friendly target.';
  if (session.config.fogOfWar && !isWithinSensorRange(unit, target)) {
    return 'That target is beyond this unit’s sensors.';
  }
  const board = effectiveSessionGrid(session, grid ?? undefined);
  return !board ||
    sessionAttackLineOfSight(session, board, unitId, targetId, target.position)
      .hasLOS
    ? null
    : 'No line of sight to that target.';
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
