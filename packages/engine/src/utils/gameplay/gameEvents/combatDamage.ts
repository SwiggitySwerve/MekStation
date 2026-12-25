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

import { createEventBase } from './base';

interface ICombatEventContext {
  readonly gameId: string;
  readonly sequence: number;
  readonly turn: number;
}

interface ICreateDamageAppliedEventInput
  extends
    ICombatEventContext,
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

interface ICreateLocationDestroyedEventInput extends ICombatEventContext {
  readonly unitId: string;
  readonly location: string;
  readonly cascadedTo?: string;
  readonly viaTransfer?: boolean;
  readonly blownOff?: true;
  readonly phase?: GamePhase;
}

/**
 * Per `integrate-damage-pipeline`: location's internal structure reached
 * zero. Optionally carries `cascadedTo` when destruction triggered a
 * linked-location destruction (side torso -> arm cascade).
 *
 * Per `add-combat-fidelity-suite` Phase 2: `viaTransfer` distinguishes
 * direct destruction (`false`) from cascade destruction (`true` - residual
 * damage flowed in from a previous destroyed location).
 */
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

interface ICreateTransferDamageEventInput extends ICombatEventContext {
  readonly unitId: string;
  readonly fromLocation: string;
  readonly toLocation: string;
  readonly damage: number;
  readonly phase?: GamePhase;
}

/**
 * Per `integrate-damage-pipeline`: damage transferred from a destroyed
 * `fromLocation` to its canonical `toLocation`. Multiple events may fire in
 * sequence for a single shot (arm -> side torso -> center torso).
 */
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
 * Per `integrate-damage-pipeline`: a specific component has been destroyed by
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
