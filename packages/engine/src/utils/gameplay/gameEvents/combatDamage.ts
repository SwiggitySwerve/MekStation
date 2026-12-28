import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';

import {
  GameEventType,
  GamePhase,
  type IComponentDestroyedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type ILocationDestroyedPayload,
  type ITransferDamagePayload,
} from '@/types/gameplay';

import type { IFixedPhaseEventContext } from './eventContext';

import { createEventBase } from './base';

interface ICreateDamageAppliedEventInput
  extends
    IFixedPhaseEventContext,
    Pick<
      IDamageAppliedPayload,
      | 'aerospaceState'
      | 'aerospaceEvents'
      | 'sourceUnitId'
      | 'phaseDamage'
      | 'cowlDamage'
      | 'mountJamRoll'
      | 'shieldAbsorbed'
    > {
  readonly unitId: string;
  readonly location: string;
  readonly damage: number;
  readonly armorRemaining: number;
  readonly structureRemaining: number;
  readonly locationDestroyed: boolean;
  readonly criticals?: readonly string[];
  readonly phase?: GamePhase;
  /** An Edge reroll of the location this damage lands on. */
  readonly edge?: IHitLocationEdgeSpend;
}

export function createDamageAppliedEvent(
  input: ICreateDamageAppliedEventInput,
): IGameEvent {
  const {
    armorRemaining,
    cowlDamage,
    aerospaceState,
    aerospaceEvents,
    criticals,
    damage,
    edge,
    gameId,
    location,
    locationDestroyed,
    mountJamRoll,
    phase = GamePhase.WeaponAttack,
    phaseDamage,
    shieldAbsorbed,
    sequence,
    structureRemaining,
    sourceUnitId,
    turn,
    unitId,
  } = input;
  const payload: IDamageAppliedPayload = {
    ...(aerospaceState ? { aerospaceState, aerospaceEvents } : {}),
    ...(sourceUnitId !== undefined ? { sourceUnitId } : {}),
    unitId,
    location,
    damage,
    ...(phaseDamage !== undefined ? { phaseDamage } : {}),
    ...(cowlDamage !== undefined ? { cowlDamage } : {}),
    ...(mountJamRoll !== undefined ? { mountJamRoll } : {}),
    ...(shieldAbsorbed ? { shieldAbsorbed } : {}),
    armorRemaining,
    structureRemaining,
    locationDestroyed,
    criticals,
    ...edge,
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.DamageApplied,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

type ICreateLocationDestroyedEventInput = IFixedPhaseEventContext &
  ILocationDestroyedPayload & { readonly phase?: GamePhase };

/** A location's internal structure is gone; see `ILocationDestroyedPayload`. */
export function createLocationDestroyedEvent(
  input: ICreateLocationDestroyedEventInput,
): IGameEvent {
  const {
    blownOff,
    cascadedTo,
    gameId,
    location,
    phase = GamePhase.WeaponAttack,
    sequence,
    turn,
    unitId,
    viaTransfer,
  } = input;
  const payload: ILocationDestroyedPayload = {
    unitId,
    location,
    cascadedTo,
    viaTransfer,
    ...(blownOff ? { blownOff } : {}),
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.LocationDestroyed,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

type ICreateTransferDamageEventInput = IFixedPhaseEventContext &
  ITransferDamagePayload & { readonly phase?: GamePhase };

export function createTransferDamageEvent(
  input: ICreateTransferDamageEventInput,
): IGameEvent {
  const {
    damage,
    fromLocation,
    gameId,
    phase = GamePhase.WeaponAttack,
    sequence,
    toLocation,
    turn,
    unitId,
  } = input;
  const payload: ITransferDamagePayload = {
    unitId,
    fromLocation,
    toLocation,
    damage,
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.TransferDamage,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

/**
 * A specific component has been destroyed by
 * a critical-hit roll. Provides slot index for UI highlight and
 * `componentType` for icon selection.
 */
export function createComponentDestroyedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  location: string,
  componentType: string,
  slotIndex: number,
  componentName?: string,
  phase: GamePhase = GamePhase.WeaponAttack,
  ammoBinId?: string,
): IGameEvent {
  const payload: IComponentDestroyedPayload = {
    unitId,
    location,
    componentType,
    slotIndex,
    componentName,
    ...(ammoBinId !== undefined ? { ammoBinId } : {}),
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.ComponentDestroyed,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}
