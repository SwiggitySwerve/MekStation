import type {
  IArtemisFcsKind,
  ICriticalHitResolvedPayload,
} from '@/types/gameplay';

import { isAutocannon } from '../autocannonModes';
import { isRiscPulseModuleName } from '../riscPulseModule';

export function normalizeEquipmentText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function isRiscLaserPulseModuleLinkedCritical(
  payload: ICriticalHitResolvedPayload,
): payload is ICriticalHitResolvedPayload & {
  readonly linkedCriticalWeaponId: string;
} {
  return (
    payload.destroyed === true &&
    isRiscPulseModuleName(payload.componentName) &&
    typeof payload.linkedCriticalWeaponId === 'string' &&
    payload.linkedCriticalWeaponId.length > 0
  );
}

export function isAutocannonCriticalComponent(
  payload: ICriticalHitResolvedPayload,
): boolean {
  return isAutocannon(payload.weaponId ?? '', payload.componentName);
}

/** The fire control system a lowercased, alphanumeric-only name stands for. */
export function artemisFcsKindFromNormalizedId(
  normalized: string,
): IArtemisFcsKind | undefined {
  if (normalized.includes('ammo') || normalized.includes('capable')) {
    return undefined;
  }
  if (/prototypeartemisiv|artemisivproto|protoartemisiv/.test(normalized)) {
    return 'prototype_artemis_iv';
  }
  if (normalized.includes('apollo')) return 'apollo';
  if (normalized.includes('artemisv')) return 'artemis_v';
  return normalized.includes('artemisiv') ? 'artemis_iv' : undefined;
}

export function artemisFcsKindForComponent(
  componentName: string,
): IArtemisFcsKind | undefined {
  return artemisFcsKindFromNormalizedId(normalizeEquipmentText(componentName));
}

export function isSuperCooledMyomerCriticalComponent(
  componentName: string,
): boolean {
  const normalized = normalizeEquipmentText(componentName);
  return normalized === 'scm' || normalized.includes('supercooledmyomer');
}

export function isEmergencyCoolantSystemCriticalComponent(
  componentName: string,
): boolean {
  return normalizeEquipmentText(componentName).includes('emergencycoolant');
}

export function isHarJelCriticalComponent(
  payload: ICriticalHitResolvedPayload,
): boolean {
  return (
    payload.componentType === 'equipment' &&
    payload.breached === true &&
    normalizeEquipmentText(payload.componentName) === 'harjel'
  );
}

export function isECMCriticalComponent(componentName: string): boolean {
  const normalized = normalizeEquipmentText(componentName);
  return normalized.includes('ecm') || normalized.includes('cews');
}

export function isGenericECMCriticalComponent(component: string): boolean {
  return (
    component === 'ecm' ||
    component === 'ecmsuite' ||
    component === 'cews' ||
    component === 'cewssuite'
  );
}

export function isActiveProbeCriticalComponent(componentName: string): boolean {
  const normalized = normalizeEquipmentText(componentName);
  return (
    normalized.includes('activeprobe') ||
    normalized.includes('beagle') ||
    normalized.includes('bloodhound') ||
    normalized.includes('bap') ||
    normalized.includes('cews')
  );
}

export function isGenericActiveProbeCriticalComponent(
  component: string,
): boolean {
  return (
    component === 'probe' ||
    component === 'activeprobe' ||
    component === 'bap' ||
    component === 'cews' ||
    component === 'cewssuite'
  );
}
