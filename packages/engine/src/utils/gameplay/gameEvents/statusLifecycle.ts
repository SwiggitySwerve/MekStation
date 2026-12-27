import {
  GameEventType,
  type IConsciousnessRolledPayload,
  type IGameEvent,
  type IPilotHitPayload,
  type IPilotWakeUpRolledPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';

import type {
  GameplayEventContextArgs,
  IGameplayEventContext,
} from './eventContext';

import { createEventBase } from './base';
import { createStatusCheckEvent } from './statusChecksCommon';

type PilotHitEdgeOptions = Pick<
  IPilotHitPayload,
  | 'knockedOutRoles'
  | 'pilotExtraHits'
  | 'edgeReroll'
  | 'edgeSuperseded'
  | 'edgeTrigger'
  | 'edgePointsRemaining'
>;

export interface ICreatePilotHitEventInput
  extends
    IGameplayEventContext,
    Omit<IPilotHitPayload, keyof PilotHitEdgeOptions | 'rolls'> {
  readonly edge?: PilotHitEdgeOptions;
}

type PilotHitEventArgs = [
  ...GameplayEventContextArgs,
  wounds: number,
  totalWounds: number,
  source: IPilotHitPayload['source'],
  consciousnessCheckRequired: boolean,
  consciousnessCheckPassed?: boolean,
  edge?: PilotHitEdgeOptions,
];

function normalizePilotHitEventInput(
  args: [ICreatePilotHitEventInput] | PilotHitEventArgs,
): ICreatePilotHitEventInput {
  if (args.length === 1) return args[0];

  const [
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    wounds,
    totalWounds,
    source,
    consciousnessCheckRequired,
    consciousnessCheckPassed,
    edge,
  ] = args;
  return {
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    wounds,
    totalWounds,
    source,
    consciousnessCheckRequired,
    consciousnessCheckPassed,
    edge,
  };
}

export function createPilotHitEvent(
  ...args: [ICreatePilotHitEventInput] | PilotHitEventArgs
): IGameEvent {
  const eventInput = normalizePilotHitEventInput(args);
  const payload: IPilotHitPayload = {
    unitId: eventInput.unitId,
    wounds: eventInput.wounds,
    totalWounds: eventInput.totalWounds,
    source: eventInput.source,
    consciousnessCheckRequired: eventInput.consciousnessCheckRequired,
    consciousnessCheckPassed: eventInput.consciousnessCheckPassed,
    ...(eventInput.edge?.knockedOutRoles?.length
      ? { knockedOutRoles: eventInput.edge.knockedOutRoles }
      : {}),
    ...(eventInput.edge?.pilotExtraHits && {
      pilotExtraHits: eventInput.edge.pilotExtraHits,
    }),
    ...(eventInput.edge?.edgeReroll !== undefined
      ? { edgeReroll: eventInput.edge.edgeReroll }
      : {}),
    ...(eventInput.edge?.edgeSuperseded !== undefined
      ? { edgeSuperseded: eventInput.edge.edgeSuperseded }
      : {}),
    ...(eventInput.edge?.edgeTrigger !== undefined
      ? { edgeTrigger: eventInput.edge.edgeTrigger }
      : {}),
    ...(eventInput.edge?.edgePointsRemaining !== undefined
      ? { edgePointsRemaining: eventInput.edge.edgePointsRemaining }
      : {}),
  };

  return createStatusCheckEvent(GameEventType.PilotHit, eventInput, payload);
}

export interface ICreateUnitDestroyedEventInput extends IGameplayEventContext {
  readonly cause: IUnitDestroyedPayload['cause'];
  readonly options?: { readonly killerUnitId?: string };
}

type UnitDestroyedEventArgs = [
  ...GameplayEventContextArgs,
  cause: IUnitDestroyedPayload['cause'],
  options?: ICreateUnitDestroyedEventInput['options'],
];

function normalizeUnitDestroyedEventInput(
  args: [ICreateUnitDestroyedEventInput] | UnitDestroyedEventArgs,
): ICreateUnitDestroyedEventInput {
  if (args.length === 1) return args[0];

  const [gameId, sequence, turn, phase, unitId, cause, options] = args;
  return { gameId, sequence, turn, phase, unitId, cause, options };
}

export function createUnitDestroyedEvent(
  ...args: [ICreateUnitDestroyedEventInput] | UnitDestroyedEventArgs
): IGameEvent {
  const eventInput = normalizeUnitDestroyedEventInput(args);
  const payload: IUnitDestroyedPayload = {
    unitId: eventInput.unitId,
    cause: eventInput.cause,
    ...(eventInput.options?.killerUnitId !== undefined
      ? { killerUnitId: eventInput.options.killerUnitId }
      : {}),
  };

  return createStatusCheckEvent(
    GameEventType.UnitDestroyed,
    eventInput,
    payload,
  );
}

export function createPilotWakeUpRolledEvent(
  input: IGameplayEventContext & IPilotWakeUpRolledPayload,
): IGameEvent {
  const payload: IPilotWakeUpRolledPayload = {
    unitId: input.unitId,
    targetNumber: input.targetNumber,
    roll: input.roll,
    awake: input.awake,
    ...(input.crewRole && { crewRole: input.crewRole }),
  };
  return createStatusCheckEvent(
    GameEventType.PilotWakeUpRolled,
    input,
    payload,
  );
}

export function createConsciousnessRolledEvent({
  gameId,
  sequence,
  turn,
  phase,
  ...payload
}: IGameplayEventContext & IConsciousnessRolledPayload): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.ConsciousnessRolled,
      turn,
      phase,
      payload.unitId,
    ),
    payload,
  };
}
