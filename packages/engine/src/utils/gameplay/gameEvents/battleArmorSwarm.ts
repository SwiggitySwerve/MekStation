import type {
  ISwarmAttachedPayload,
  ISwarmDamagePayload,
  ISwarmDismountedPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
} from '@/types/gameplay';

import {
  createBattleArmorEventBase as createBattleArmorSwarmEventBase,
  type IBattleArmorEventContext,
} from './battleArmorCommon';

/** A swarm attack roll succeeded: the squad is now attached. */
export function createSwarmAttachedEvent(
  input: IBattleArmorEventContext & ISwarmAttachedPayload,
): IGameEvent {
  return {
    ...createBattleArmorSwarmEventBase(input, GameEventType.SwarmAttached),
    payload: {
      unitId: input.unitId,
      targetUnitId: input.targetUnitId,
      rollTotal: input.rollTotal,
      targetNumber: input.targetNumber,
    },
  };
}

/**
 * Emitted for every per-turn swarm damage tick while attached.
 */
interface ICreateSwarmDamageEventInput extends IBattleArmorEventContext {
  readonly targetUnitId: string;
  readonly damage: number;
  readonly locationLabel: string;
}

type SwarmDamageLegacyArgs = [
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  targetUnitId: string,
  damage: number,
  locationLabel: string,
];

function swarmDamageInput(
  input: ICreateSwarmDamageEventInput | string,
  legacy: [] | SwarmDamageLegacyArgs,
): ICreateSwarmDamageEventInput {
  if (typeof input !== 'string') return input;
  const [sequence, turn, phase, unitId, targetUnitId, damage, locationLabel] =
    legacy as SwarmDamageLegacyArgs;
  return {
    gameId: input,
    sequence,
    turn,
    phase,
    unitId,
    targetUnitId,
    damage,
    locationLabel,
  };
}

export function createSwarmDamageEvent(
  input: ICreateSwarmDamageEventInput | string,
  ...legacy: [] | SwarmDamageLegacyArgs
): IGameEvent {
  const eventInput = swarmDamageInput(input, legacy);
  const payload: ISwarmDamagePayload = {
    unitId: eventInput.unitId,
    targetUnitId: eventInput.targetUnitId,
    damage: eventInput.damage,
    locationLabel: eventInput.locationLabel,
  };
  return {
    ...createBattleArmorSwarmEventBase(eventInput, GameEventType.SwarmDamage),
    payload,
  };
}

/**
 * Emitted when a swarming BA squad detaches.
 */
interface ICreateSwarmDismountedEventInput extends IBattleArmorEventContext {
  readonly targetUnitId: string;
  readonly cause: ISwarmDismountedPayload['cause'];
  readonly dismountDamage: number;
}

type SwarmDismountedLegacyArgs = [
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  targetUnitId: string,
  cause: ISwarmDismountedPayload['cause'],
  dismountDamage: number,
];

function swarmDismountedInput(
  input: ICreateSwarmDismountedEventInput | string,
  legacy: [] | SwarmDismountedLegacyArgs,
): ICreateSwarmDismountedEventInput {
  if (typeof input !== 'string') return input;
  const [sequence, turn, phase, unitId, targetUnitId, cause, dismountDamage] =
    legacy as SwarmDismountedLegacyArgs;
  return {
    gameId: input,
    sequence,
    turn,
    phase,
    unitId,
    targetUnitId,
    cause,
    dismountDamage,
  };
}

export function createSwarmDismountedEvent(
  input: ICreateSwarmDismountedEventInput | string,
  ...legacy: [] | SwarmDismountedLegacyArgs
): IGameEvent {
  const eventInput = swarmDismountedInput(input, legacy);
  const payload: ISwarmDismountedPayload = {
    unitId: eventInput.unitId,
    targetUnitId: eventInput.targetUnitId,
    cause: eventInput.cause,
    dismountDamage: eventInput.dismountDamage,
  };
  return {
    ...createBattleArmorSwarmEventBase(
      eventInput,
      GameEventType.SwarmDismounted,
    ),
    payload,
  };
}
