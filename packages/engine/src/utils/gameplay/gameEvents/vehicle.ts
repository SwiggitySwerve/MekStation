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

import type {
  GameplayEventContextArgs,
  IGameplayEventContext,
} from './eventContext';

import { createEventBase } from './base';
import { createStatusCheckEvent } from './statusChecksCommon';

/**
 * Emitted when a vehicle hit triggers a motive-damage roll. The severity
 * and mpPenalty match the 2d6 motive-damage table (TW p.193).
 */
type ICreateMotiveDamagedEventInput = IGameplayEventContext &
  IMotiveDamagedPayload;

type MotiveDamagedEventArgs = [
  ...GameplayEventContextArgs,
  severity: IMotiveDamagedPayload['severity'],
  mpPenalty: number,
  rolls?: readonly number[],
];

function normalizeMotiveDamagedEventInput(
  args: [ICreateMotiveDamagedEventInput] | MotiveDamagedEventArgs,
): ICreateMotiveDamagedEventInput {
  if (args.length === 1) return args[0];

  const [gameId, sequence, turn, phase, unitId, severity, mpPenalty, rolls] =
    args;
  return {
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    severity,
    mpPenalty,
    rolls,
  };
}

export function createMotiveDamagedEvent(
  ...args: [ICreateMotiveDamagedEventInput] | MotiveDamagedEventArgs
): IGameEvent {
  const eventInput = normalizeMotiveDamagedEventInput(args);
  const payload: IMotiveDamagedPayload = {
    unitId: eventInput.unitId,
    severity: eventInput.severity,
    mpPenalty: eventInput.mpPenalty,
    rolls: eventInput.rolls,
  };
  return createStatusCheckEvent(
    GameEventType.MotiveDamaged,
    eventInput,
    payload,
  );
}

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
