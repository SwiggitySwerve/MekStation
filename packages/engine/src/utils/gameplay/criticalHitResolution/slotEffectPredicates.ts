import type {
  IComponentDamageState,
  ICriticalEffectOptions,
  ICriticalSlotEntry,
} from './types';

import { isAutocannon } from '../autocannonModes';
import { usesCoreAutocannonHits } from '../coreRules';
import {
  isEmergencyCoolantSystemCriticalComponent,
  isSuperCooledMyomerCriticalComponent,
  normalizeEquipmentText,
} from '../gameState/criticalHitPayloadPredicates';
import { hasPlaytest3Rule } from '../optionalRuleKeys';
import { isRiscPulseModuleName } from '../riscPulseModule';

export function addUniqueString(
  values: readonly string[] | undefined,
  value: string,
): readonly string[] {
  return values?.includes(value) ? values : [...(values ?? []), value];
}

/** The first critical on an autocannon, where a rule makes it hold. */
export function isFirstAutocannonCritical(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
  options: ICriticalEffectOptions,
): boolean {
  const key = autocannonCriticalKey(slot);
  return (
    (hasPlaytest3Rule(options.optionalRules) ||
      usesCoreAutocannonHits(options.optionalRules)) &&
    isAutocannonCriticalSlot(slot) &&
    !(componentDamage.playtestAutocannonFirstCrits ?? []).includes(key)
  );
}

export function autocannonCriticalKey(slot: ICriticalSlotEntry): string {
  return slot.weaponId ?? slot.componentName;
}

export function isShieldEquipment(slot: ICriticalSlotEntry): boolean {
  return (
    slot.componentType === 'equipment' && /\bshield\b/i.test(slot.componentName)
  );
}

export function isEmergencyCoolantSystemEquipment(
  slot: ICriticalSlotEntry,
): boolean {
  return (
    slot.componentType === 'equipment' &&
    isEmergencyCoolantSystemCriticalComponent(slot.componentName)
  );
}

export function isSuperCooledMyomerEquipment(
  slot: ICriticalSlotEntry,
): boolean {
  return (
    slot.componentType === 'equipment' &&
    isSuperCooledMyomerCriticalComponent(slot.componentName)
  );
}

export function isHarJelEquipment(slot: ICriticalSlotEntry): boolean {
  if (slot.componentType !== 'equipment') {
    return false;
  }

  return normalizeEquipmentText(slot.componentName) === 'harjel';
}

export function isHarJelSecondaryCriticalEquipment(
  slot: ICriticalSlotEntry,
  options: ICriticalEffectOptions,
): boolean {
  if (slot.componentType !== 'equipment') {
    return false;
  }

  const normalized = normalizeEquipmentText(slot.componentName);
  return (
    options.secondaryEffects !== false &&
    (normalized === 'harjelii' || normalized === 'harjeliii')
  );
}

export function isRiscLaserPulseModuleLinkedCritical(
  slot: ICriticalSlotEntry,
  componentDamage: IComponentDamageState,
): slot is ICriticalSlotEntry & { readonly linkedCriticalWeaponId: string } {
  return (
    slot.componentType === 'equipment' &&
    isRiscPulseModuleName(slot.componentName) &&
    slot.linkedCriticalWeaponId !== undefined &&
    !componentDamage.weaponsDestroyed.includes(slot.linkedCriticalWeaponId)
  );
}

export function isArtemisFcsCriticalSlot(
  slot: ICriticalSlotEntry,
): slot is ICriticalSlotEntry & { readonly linkedCriticalWeaponId: string } {
  if (
    slot.componentType !== 'equipment' ||
    slot.linkedCriticalWeaponId === undefined
  ) {
    return false;
  }

  const normalized = normalizeEquipmentText(slot.componentName);
  return (
    normalized.includes('artemisiv') ||
    normalized.includes('artemisv') ||
    normalized.includes('apollo')
  );
}

export function representedEquipmentExplosionDamage(
  slot: ICriticalSlotEntry,
  options: ICriticalEffectOptions,
): number | undefined {
  return slot.componentType === 'equipment'
    ? representedExplosionDamage(slot, options)
    : undefined;
}

export function representedHotLoadedWeaponExplosionDamage(
  slot: ICriticalSlotEntry,
  options: ICriticalEffectOptions,
): number | undefined {
  return slot.hotLoaded === true &&
    (slot.componentType === 'weapon' || slot.componentType === 'equipment')
    ? representedExplosionDamage(slot, options)
    : undefined;
}

/** A slot's positive explosion damage, unless its rule is switched off. */
function representedExplosionDamage(
  slot: ICriticalSlotEntry,
  options: ICriticalEffectOptions,
): number | undefined {
  if (slot.explosionDamage === undefined || slot.explosionDamage <= 0) {
    return undefined;
  }

  if (
    slot.explosionRequiresSecondaryEffects === true &&
    options.secondaryEffects === false
  ) {
    return undefined;
  }

  return slot.explosionDamage;
}

function isAutocannonCriticalSlot(slot: ICriticalSlotEntry): boolean {
  return (
    (slot.componentType === 'weapon' || slot.componentType === 'equipment') &&
    isAutocannon(slot.weaponId ?? '', slot.componentName)
  );
}
