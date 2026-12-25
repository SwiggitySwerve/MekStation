import { CriticalEffectType, type ICriticalEffect } from '@/types/gameplay';

import type { IComponentDamageState, ICriticalSlotEntry } from './types';

export function applyWeaponHit(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
): { effect: ICriticalEffect; updatedDamage: IComponentDamageState } {
  const weaponName = slot.weaponId ?? slot.componentName;
  const updatedDamage = {
    ...componentDamage,
    weaponsDestroyed: [...componentDamage.weaponsDestroyed, weaponName],
  };

  return {
    effect: {
      type: CriticalEffectType.WeaponDestroyed,
      equipmentDestroyed: slot.componentName,
      weaponDisabled: weaponName,
    },
    updatedDamage,
  };
}

export function applyHeatSinkHit(componentDamage: IComponentDamageState): {
  effect: ICriticalEffect;
  updatedDamage: IComponentDamageState;
} {
  const updatedDamage = {
    ...componentDamage,
    heatSinksDestroyed: componentDamage.heatSinksDestroyed + 1,
  };

  return {
    effect: {
      type: CriticalEffectType.HeatSinkDestroyed,
    },
    updatedDamage,
  };
}

export function applyJumpJetHit(componentDamage: IComponentDamageState): {
  effect: ICriticalEffect;
  updatedDamage: IComponentDamageState;
} {
  const updatedDamage = {
    ...componentDamage,
    jumpJetsDestroyed: componentDamage.jumpJetsDestroyed + 1,
  };

  return {
    effect: {
      type: CriticalEffectType.JumpJetDestroyed,
    },
    updatedDamage,
  };
}

export function applyAmmoHit(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
): { effect: ICriticalEffect; updatedDamage: IComponentDamageState } {
  return {
    effect: {
      type: CriticalEffectType.AmmoExplosion,
      equipmentDestroyed: slot.componentName,
    },
    updatedDamage: componentDamage,
  };
}
