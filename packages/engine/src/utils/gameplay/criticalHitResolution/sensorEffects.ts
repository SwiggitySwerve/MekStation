import { CriticalEffectType, type ICriticalEffect } from '@/types/gameplay';

import type { IComponentDamageState } from './types';

import { LIFE_SUPPORT_DESTRUCTION_THRESHOLD } from './constants';

export function applySensorHit(componentDamage: IComponentDamageState): {
  effect: ICriticalEffect;
  updatedDamage: IComponentDamageState;
} {
  const newHits = componentDamage.sensorHits + 1;
  const updatedDamage = { ...componentDamage, sensorHits: newHits };

  return {
    effect: {
      type: CriticalEffectType.SensorHit,
    },
    updatedDamage,
  };
}

/**
 * Total Warfare p. 43: two life-support critical hits set the disabled flag.
 * Pilot heat damage has its own thresholds (`getPilotHeatDamage`).
 */
export function applyLifeSupportHit(componentDamage: IComponentDamageState): {
  effect: ICriticalEffect;
  updatedDamage: IComponentDamageState;
} {
  const newHits = componentDamage.lifeSupport + 1;
  const updatedDamage = { ...componentDamage, lifeSupport: newHits };
  const disabled = newHits >= LIFE_SUPPORT_DESTRUCTION_THRESHOLD;

  return {
    effect: {
      type: CriticalEffectType.LifeSupportHit,
      ...(disabled ? { lifeSupportDisabled: true } : {}),
    },
    updatedDamage,
  };
}
