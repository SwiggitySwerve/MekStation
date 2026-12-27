import type { IComponentDamageState } from '@/types/gameplay/GameSessionInterfaces';

import {
  buildCriticalSlotManifest,
  buildDefaultCriticalSlotManifest,
  type CriticalSlotManifest,
} from '../criticalHitResolution';

export const DEFAULT_COMPONENT_DAMAGE: IComponentDamageState = {
  engineHits: 0,
  gyroHits: 0,
  sensorHits: 0,
  lifeSupport: 0,
  cockpitHit: false,
  actuators: {},
  weaponsDestroyed: [],
  heatSinksDestroyed: 0,
  jumpJetsDestroyed: 0,
};

/** A fresh right torso holding one AC/20 ammo slot and one heat sink. */
export function ammoAndHeatSinkTorso() {
  return buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'ammo',
        componentName: 'AC/20 Ammo',
        destroyed: false,
      },
      {
        slotIndex: 1,
        componentType: 'heat_sink',
        componentName: 'Heat Sink',
        destroyed: false,
      },
    ],
  });
}

export function makeDiceRoller(values: number[]) {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx++;
    return val;
  };
}

export function makeManifestWithWeapons(): CriticalSlotManifest {
  const base = buildDefaultCriticalSlotManifest();
  return {
    ...base,
    right_torso: [
      ...base.right_torso,
      {
        slotIndex: 3,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        destroyed: false,
        weaponId: 'weapon-ml-1',
      },
      {
        slotIndex: 4,
        componentType: 'heat_sink',
        componentName: 'Heat Sink',
        destroyed: false,
      },
      {
        slotIndex: 5,
        componentType: 'jump_jet',
        componentName: 'Jump Jet',
        destroyed: false,
      },
      {
        slotIndex: 6,
        componentType: 'ammo',
        componentName: 'AC/5 Ammo',
        destroyed: false,
      },
      {
        slotIndex: 7,
        componentType: 'equipment',
        componentName: 'Communications Equipment',
        destroyed: false,
      },
    ],
  };
}

export { ActuatorType } from '@/types/construction/MechConfigurationSystem';
export { CriticalEffectType } from '@/types/gameplay';
export {
  rollCriticalHits,
  selectCriticalSlot,
  buildDefaultCriticalSlotManifest,
  buildCriticalSlotManifest,
  resolveCriticalHits,
  applyCriticalHitEffect,
  checkTACTrigger,
  processTAC,
} from '../criticalHitResolution';
export type { ICriticalSlotEntry } from '../criticalHitResolution';
