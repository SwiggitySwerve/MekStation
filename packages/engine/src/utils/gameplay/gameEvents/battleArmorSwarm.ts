import type {
  ISwarmAttachedPayload,
  ISwarmDamagePayload,
  ISwarmDismountedPayload,
} from '@/types/gameplay';

import { GameEventType, type IGameEvent } from '@/types/gameplay';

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
export function createSwarmDamageEvent(
  input: IBattleArmorEventContext & ISwarmDamagePayload,
): IGameEvent {
  const payload: ISwarmDamagePayload = {
    unitId: input.unitId,
    targetUnitId: input.targetUnitId,
    damage: input.damage,
    locationLabel: input.locationLabel,
  };
  return {
    ...createBattleArmorSwarmEventBase(input, GameEventType.SwarmDamage),
    payload,
  };
}

/**
 * Emitted when a swarming BA squad detaches.
 */
export function createSwarmDismountedEvent(
  input: IBattleArmorEventContext & ISwarmDismountedPayload,
): IGameEvent {
  const payload: ISwarmDismountedPayload = {
    unitId: input.unitId,
    targetUnitId: input.targetUnitId,
    cause: input.cause,
    dismountDamage: input.dismountDamage,
  };
  return {
    ...createBattleArmorSwarmEventBase(input, GameEventType.SwarmDismounted),
    payload,
  };
}
