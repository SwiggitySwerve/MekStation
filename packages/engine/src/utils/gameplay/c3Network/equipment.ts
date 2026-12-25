import type { IGameState } from '@/types/gameplay';

import type { CriticalSlotManifest } from '../criticalHitResolution/types';
import type { IC3NetworkUnit } from './types';

const C3_CRITICAL_LOCATION_BY_CATALOG_LOCATION: Readonly<
  Record<string, string>
> = {
  HEAD: 'head',
  CENTER_TORSO: 'center_torso',
  LEFT_TORSO: 'left_torso',
  RIGHT_TORSO: 'right_torso',
  LEFT_ARM: 'left_arm',
  RIGHT_ARM: 'right_arm',
  LEFT_LEG: 'left_leg',
  RIGHT_LEG: 'right_leg',
};

export function normalizeC3CriticalText(text: string): string {
  return text
    .replace(/^\d+-/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^(is|clan|cl)/, '');
}

export function criticalLocationFromC3SourceLocation(
  sourceLocation: string | undefined,
): string | undefined {
  if (!sourceLocation) return undefined;
  const normalized = sourceLocation
    .split(',')[0]
    ?.trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return normalized
    ? C3_CRITICAL_LOCATION_BY_CATALOG_LOCATION[normalized]
    : undefined;
}

export function criticalSlotTextMatchesC3Role(
  role: IC3NetworkUnit['role'],
  componentName: string,
): boolean {
  const normalized = normalizeC3CriticalText(componentName);
  if (role === 'c3i') {
    return normalized.includes('c3i') || normalized.includes('improvedc3');
  }
  return normalized.includes('c3') && normalized.includes(role);
}

export function isC3EquipmentDestroyedByCriticalManifest(
  equipment: NonNullable<IGameState['units'][string]['c3Equipment']>[number],
  manifest: CriticalSlotManifest | undefined,
): boolean {
  if (!manifest) return false;

  const sourceLocation = criticalLocationFromC3SourceLocation(
    equipment.sourceLocation,
  );
  const slotGroups =
    sourceLocation !== undefined
      ? [manifest[sourceLocation] ?? []]
      : Object.values(manifest);
  const sourceEquipment = normalizeC3CriticalText(equipment.sourceEquipmentId);

  return slotGroups.some((slots) =>
    slots.some((slot) => {
      const component = normalizeC3CriticalText(slot.componentName);
      const isMatchingMount =
        component === sourceEquipment ||
        component.includes(sourceEquipment) ||
        sourceEquipment.includes(component) ||
        criticalSlotTextMatchesC3Role(equipment.role, slot.componentName);

      return isMatchingMount && slot.destroyed;
    }),
  );
}

/**
 * Whether each of the unit's C3 master computers works, one per mount location,
 * in equipment order. Two computers in one location count as one.
 */
export function c3MasterComputers(
  unit: IGameState['units'][string],
  manifest: CriticalSlotManifest | undefined,
): readonly boolean[] {
  const mounts = unit.c3Equipment?.filter((each) => each.role === 'master');
  return Array.from(
    new Set(mounts?.map((mount) => mount.sourceLocation)),
    (location) =>
      mounts!.some(
        (mount) =>
          mount.sourceLocation === location &&
          !isC3EquipmentDestroyedByCriticalManifest(mount, manifest),
      ),
  );
}

export function hasUsableC3EquipmentForRole(
  unit: IGameState['units'][string],
  role: IC3NetworkUnit['role'],
  manifest: CriticalSlotManifest | undefined,
): boolean {
  const c3Equipment = unit.c3Equipment;
  if (!c3Equipment || c3Equipment.length === 0) return true;

  const roleEquipment = c3Equipment.filter(
    (equipment) => equipment.role === role,
  );
  if (roleEquipment.length === 0) return false;

  return roleEquipment.some(
    (equipment) =>
      !isC3EquipmentDestroyedByCriticalManifest(equipment, manifest),
  );
}
