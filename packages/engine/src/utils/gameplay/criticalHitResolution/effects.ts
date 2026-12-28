import { isReactiveArmorSlotName } from '@/utils/equipment/unhittableSlots';
import { parsePipeSeparatedCritEntry } from '@/utils/physical/criticalSlotUtils';

import type {
  CriticalHitEvent,
  IComponentDamageState,
  ICriticalEffectOptions,
  ICriticalHitApplicationResult,
  ICriticalSlotEntry,
} from './types';

import { describeEffect } from './effectDescriptions';
import { resolveCriticalSlotEffect } from './slotEffectResolution';

export function applyCriticalHitEffect(
  slot: ICriticalSlotEntry,
  unitId: string,
  location: string,
  componentDamage: IComponentDamageState,
  options: ICriticalEffectOptions = {},
): ICriticalHitApplicationResult {
  const { goneWithLimb } = options;
  const events: CriticalHitEvent[] = [];
  const effectResolution = resolveCriticalSlotEffect({
    slot: goneWithLimb ? { ...slot, explosionDamage: undefined } : slot,
    unitId,
    location,
    componentDamage: { ...componentDamage },
    events,
    effectOptions: goneWithLimb
      ? { ...options, secondaryEffects: false }
      : options,
  });
  // Only actuators add events of their own in a limb: the rolls they ask for.
  if (goneWithLimb) events.length = 0;

  const [componentName, pairedName] =
    slot.pairedAmmoBinId !== undefined
      ? parsePipeSeparatedCritEntry(slot.componentName)
      : [slot.componentName];
  const resolved: CriticalHitEvent & { type: 'critical_hit_resolved' } = {
    type: 'critical_hit_resolved',
    payload: {
      unitId,
      location,
      slotIndex: slot.slotIndex,
      componentType: slot.componentType,
      componentName,
      ...(slot.weaponId !== undefined ? { weaponId: slot.weaponId } : {}),
      ...(slot.ammoBinId !== undefined ? { ammoBinId: slot.ammoBinId } : {}),
      ...(slot.hotLoaded === true ? { hotLoaded: true } : {}),
      ...(effectResolution.linkedCriticalWeaponId !== undefined
        ? { linkedCriticalWeaponId: effectResolution.linkedCriticalWeaponId }
        : {}),
      ...(effectResolution.linkedCriticalWeaponName !== undefined
        ? {
            linkedCriticalWeaponName: effectResolution.linkedCriticalWeaponName,
          }
        : {}),
      ...(effectResolution.representedExplosionDamage !== undefined
        ? { explosionDamage: effectResolution.representedExplosionDamage }
        : {}),
      // A critical hit resolves on a Reactive armor slot only when it sets
      // the armor off; the blast follows from this event.
      effect:
        !goneWithLimb && isReactiveArmorSlotName(componentName)
          ? 'Reactive armor explodes'
          : describeEffect(effectResolution.effect),
      destroyed: effectResolution.destroyed,
      ...(goneWithLimb ? { missing: true } : {}),
      ...(effectResolution.breached === true ? { breached: true } : {}),
    },
  };
  // One critical hit destroys both mounts of a superheavy slot, and each bin
  // explodes with its own rounds (Entity.java:13903-13924,
  // TWGameManager.java:24475-24482, 48fcb2f64).
  events.unshift(
    resolved,
    ...(slot.pairedAmmoBinId !== undefined
      ? [
          {
            ...resolved,
            payload: {
              ...resolved.payload,
              componentName: pairedName ?? componentName,
              ammoBinId: slot.pairedAmmoBinId,
            },
          },
        ]
      : []),
  );

  return {
    slot,
    effect: effectResolution.effect,
    events,
    updatedComponentDamage: effectResolution.updatedDamage,
    slotDestroyed: effectResolution.slotDestroyed,
    ...(effectResolution.secondaryCriticals > 0
      ? { secondaryCriticals: effectResolution.secondaryCriticals }
      : {}),
  };
}
