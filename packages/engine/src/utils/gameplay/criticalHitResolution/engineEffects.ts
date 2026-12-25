import {
  CriticalEffectType,
  type ICriticalEffect,
  PSRTrigger,
} from '@/types/gameplay';

import type {
  CriticalHitEvent,
  IComponentDamageState,
  ICriticalEffectOptions,
} from './types';

import { PILOT_DEATH_WOUND_THRESHOLD } from '../damage/constants';
import { gyroHitPsrModifier, isGyroDestroyedForType } from '../gyroRules';
import {
  ENGINE_DESTRUCTION_THRESHOLD,
  ENGINE_HEAT_PER_HIT,
  CANNOT_STAND_PENALTY,
} from './constants';

export function applyEngineHit(
  unitId: string,
  _location: string,
  componentDamage: IComponentDamageState,
  events: CriticalHitEvent[],
): { effect: ICriticalEffect; updatedDamage: IComponentDamageState } {
  const newHits = componentDamage.engineHits + 1;
  const updatedDamage = { ...componentDamage, engineHits: newHits };

  // MekStation keeps EngineHit as a local PSR trigger even though MegaMek's
  // engine-critical path handles counters, heat/destruction, and explosion
  // checks without queuing a normal fall PSR.
  events.push({
    type: 'psr_triggered',
    payload: {
      unitId,
      reason: 'Engine hit',
      additionalModifier: 0,
      triggerSource: PSRTrigger.EngineHit,
      reasonCode: PSRTrigger.EngineHit,
    },
  });

  if (newHits >= ENGINE_DESTRUCTION_THRESHOLD) {
    events.push({
      type: 'unit_destroyed',
      payload: {
        unitId,
        cause: 'engine_destroyed',
      },
    });
  }

  return {
    effect: {
      type: CriticalEffectType.EngineHit,
      heatAdded: ENGINE_HEAT_PER_HIT,
    },
    updatedDamage,
  };
}

export function applyGyroHit(
  unitId: string,
  componentDamage: IComponentDamageState,
  events: CriticalHitEvent[],
  { gyroType, optionalRules }: ICriticalEffectOptions,
): { effect: ICriticalEffect; updatedDamage: IComponentDamageState } {
  const updatedDamage = {
    ...componentDamage,
    gyroHits: componentDamage.gyroHits + 1,
  };
  const additionalModifier = gyroHitPsrModifier(updatedDamage, gyroType, {
    optionalRules,
  });

  // Per `structure-psr-reason-as-discriminated-code` (PR E): canonical
  // damage-bucket reasonCode for crit-driven gyro PSRs.
  if (additionalModifier !== undefined) {
    events.push({
      type: 'psr_triggered',
      payload: {
        unitId,
        reason: 'Gyro hit',
        additionalModifier,
        triggerSource: 'gyro_critical',
        reasonCode: PSRTrigger.GyroHit,
      },
    });
  }

  return {
    effect: {
      type: CriticalEffectType.GyroHit,
      movementPenalty: isGyroDestroyedForType(updatedDamage, gyroType, {
        optionalRules,
      })
        ? CANNOT_STAND_PENALTY
        : 0,
    },
    updatedDamage,
  };
}

export function applyCockpitHit(
  unitId: string,
  _location: string,
  componentDamage: IComponentDamageState,
  events: CriticalHitEvent[],
  secondSeatAlive = false,
): { effect: ICriticalEffect; updatedDamage: IComponentDamageState } {
  const updatedDamage = { ...componentDamage, cockpitHit: true };
  if (secondSeatAlive) {
    return {
      effect: { type: CriticalEffectType.CockpitHit, crewSurvives: true },
      updatedDamage,
    };
  }

  events.push({
    type: 'pilot_hit',
    payload: {
      unitId,
      wounds: PILOT_DEATH_WOUND_THRESHOLD,
      totalWounds: PILOT_DEATH_WOUND_THRESHOLD,
      source: 'head_hit',
      consciousnessCheckRequired: false,
    },
  });

  events.push({
    type: 'unit_destroyed',
    payload: {
      unitId,
      cause: 'pilot_death',
    },
  });

  return {
    effect: {
      type: CriticalEffectType.CockpitHit,
    },
    updatedDamage,
  };
}
