import {
  GameEventType,
  GamePhase,
  type IEmpMinefieldEffectAppliedPayload,
  type IGameEvent,
  type IMinefieldChangedPayload,
  type ISpottingDeclaredPayload,
  type ITerrainChangedPayload,
} from '@/types/gameplay';

import { createEventBase } from './base';

export {
  createAmmoExplosionEvent,
  createCriticalHitEvent,
  createCriticalHitResolvedEvent,
} from './statusCritical';
export type {
  ICreateAmmoExplosionEventInput,
  ICreateCriticalHitEventInput,
  ICreateCriticalHitResolvedEventInput,
} from './statusCritical';
export {
  createHeatDissipatedEvent,
  createHeatGeneratedEvent,
} from './statusHeat';
export type {
  ICreateHeatDissipatedEventInput,
  ICreateHeatGeneratedEventInput,
} from './statusHeat';
export {
  createPilotHitEvent,
  createPilotWakeUpRolledEvent,
  createUnitDestroyedEvent,
} from './statusLifecycle';
export type {
  ICreatePilotHitEventInput,
  ICreateUnitDestroyedEventInput,
} from './statusLifecycle';

export function createSpottingDeclaredEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  targetId: string,
): IGameEvent {
  const payload: ISpottingDeclaredPayload = {
    unitId,
    targetId,
    turn,
    mayFire: true,
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.SpottingDeclared,
      turn,
      GamePhase.WeaponAttack,
      unitId,
    ),
    payload,
  };
}

export function createTerrainChangedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  payload: ITerrainChangedPayload,
): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.TerrainChanged,
      turn,
      phase,
      payload.sourceUnitId,
    ),
    payload,
  };
}

export function createMinefieldChangedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  payload: IMinefieldChangedPayload,
): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MinefieldChanged,
      turn,
      phase,
      payload.sourceUnitId,
    ),
    payload,
  };
}

export function createEmpMinefieldEffectAppliedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  payload: IEmpMinefieldEffectAppliedPayload,
): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.EmpMinefieldEffectApplied,
      turn,
      phase,
      payload.unitId,
    ),
    payload,
  };
}

export {
  createAmmoConsumedEvent,
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createShutdownCheckEvent,
  createStartupAttemptEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
} from './statusChecks';

export {
  createPhysicalAttackDeclaredEvent,
  createPhysicalAttackResolvedEvent,
  createRetreatTriggeredEvent,
  createUnitRetreatedEvent,
} from './statusPhysical';
