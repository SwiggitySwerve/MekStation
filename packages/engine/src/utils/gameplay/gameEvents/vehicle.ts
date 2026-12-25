/**
 * Vehicle combat event factories.
 */

import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
  type IMotiveDamagedPayload,
  type IMotivePenaltyAppliedPayload,
  type ITurretLockedPayload,
  type IVehicleCrewStunnedPayload,
  type IVehicleImmobilizedPayload,
  type IVTOLCrashCheckPayload,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

/**
 * Emitted when a vehicle hit triggers a motive-damage roll. The severity
 * and mpPenalty match the 2d6 motive-damage table (TW p.193).
 */
interface ICreateMotiveDamagedEventInput extends IGameplayEventContext {
  readonly severity: IMotiveDamagedPayload['severity'];
  readonly mpPenalty: number;
  readonly rolls?: readonly number[];
}

export function createMotiveDamagedEvent(
  input: ICreateMotiveDamagedEventInput | string,
  ...legacy:
    | []
    | [
        sequence: number,
        turn: number,
        phase: GamePhase,
        unitId: string,
        severity: IMotiveDamagedPayload['severity'],
        mpPenalty: number,
        rolls?: readonly number[],
      ]
): IGameEvent {
  const [sequence, turn, phase, unitId, severity, mpPenalty, rolls] =
    legacy as [
      number,
      number,
      GamePhase,
      string,
      IMotiveDamagedPayload['severity'],
      number,
      readonly number[] | undefined,
    ];
  const eventInput =
    typeof input !== 'string'
      ? input
      : {
          gameId: input,
          sequence,
          turn,
          phase,
          unitId,
          severity,
          mpPenalty,
          rolls,
        };
  const payload: IMotiveDamagedPayload = {
    unitId: eventInput.unitId,
    severity: eventInput.severity,
    mpPenalty: eventInput.mpPenalty,
    rolls: eventInput.rolls,
  };
  return {
    ...createEventBase(
      eventInput.gameId,
      eventInput.sequence,
      GameEventType.MotiveDamaged,
      eventInput.turn,
      eventInput.phase,
      eventInput.unitId,
    ),
    payload,
  };
}

/**
 * Emitted after motive damage mutates a vehicle's effective MP — useful
 * for pathfinder invalidation and UI gauges.
 */
export function createMotivePenaltyAppliedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  previousCruiseMP: number,
  newCruiseMP: number,
  newFlankMP: number,
): IGameEvent {
  const payload: IMotivePenaltyAppliedPayload = {
    unitId,
    previousCruiseMP,
    newCruiseMP,
    newFlankMP,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MotivePenaltyApplied,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

/**
 * Emitted when a vehicle transitions to immobilized (one-way). Callers
 * pick the `cause` matching the trigger.
 */
export function createVehicleImmobilizedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  cause: IVehicleImmobilizedPayload['cause'],
): IGameEvent {
  const payload: IVehicleImmobilizedPayload = {
    unitId,
    cause,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.VehicleImmobilized,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

/**
 * Emitted when a vehicle turret is locked (primary or secondary).
 */
export function createTurretLockedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  secondary: boolean,
): IGameEvent {
  const payload: ITurretLockedPayload = {
    unitId,
    secondary,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.TurretLocked,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

/**
 * Emitted when a Crew Stunned crit applies. `phasesStunned` is the number
 * of upcoming phases skipped (typically 2 — next movement + weapon).
 */
export function createVehicleCrewStunnedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  phasesStunned: number,
): IGameEvent {
  const payload: IVehicleCrewStunnedPayload = {
    unitId,
    phasesStunned,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.VehicleCrewStunned,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

/** An airborne vehicle crashed, was forced to land, or lost height. */
export function createVTOLCrashCheckEvent(
  context: Omit<IGameplayEventContext, 'unitId'>,
  payload: IVTOLCrashCheckPayload,
): IGameEvent {
  return {
    ...createEventBase(
      context.gameId,
      context.sequence,
      GameEventType.VTOLCrashCheck,
      context.turn,
      context.phase,
      payload.unitId,
    ),
    payload,
  };
}
