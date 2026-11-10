/** Placement of one spreadable configuration mount, replaced atomically.
 * @spec openspec/changes/recover-spreadable-material-markers/specs/unit-services/spec.md
 */
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  getLocationsForConfig,
  type MechConfiguration,
} from '@/types/construction/MechConfigurationSystem';
import {
  getEquipmentCritEntries,
  isSuperHeavy,
} from '@/utils/construction/constructionRules/tonnage';
import { STEALTH_ARMOR_LOCATIONS } from '@/utils/equipment/equipmentConstants';
import { getMaterialMarkerIdentity } from '@/utils/equipment/materialMarkerEquipment';

import type { ArmActuatorConfig } from './topology';

import { getSlotParts } from './parts';
import { getAvailableSlotIndices } from './queries';

export interface IMaterialMarkerPlacementContext {
  readonly configuration: MechConfiguration;
  readonly engineType: EngineType;
  readonly gyroType: GyroType;
  readonly armActuators?: ArmActuatorConfig;
  readonly cockpitType?: string;
  readonly tonnage?: number;
}
export function allocateMaterialMarker(
  mount: IMountedEquipmentInstance,
  preferred: readonly ICriticalSlotPart[],
  equipment: readonly IMountedEquipmentInstance[],
  context?: IMaterialMarkerPlacementContext,
): IMountedEquipmentInstance {
  const count = mount.criticalSlots;
  const stealth =
    getMaterialMarkerIdentity(mount.equipmentId)?.material === 'Stealth';
  const locations = context
    ? getLocationsForConfig(context.configuration)
    : [...new Set(preferred.map((p) => p.location))];
  const allowed = stealth
    ? locations.filter((l) => STEALTH_ARMOR_LOCATIONS.includes(l))
    : locations;
  const limit = stealth ? count / STEALTH_ARMOR_LOCATIONS.length : count;
  const free = new Map(
    allowed.map((location) => [
      location,
      context
        ? getAvailableSlotIndices(
            location,
            context.engineType,
            context.gyroType,
            equipment,
            context.armActuators,
            context.cockpitType,
          )
        : preferred
            .filter((p) => p.location === location)
            .flatMap((p) => p.slots),
    ]),
  );
  const allocation = new Map<MechLocation, number[]>();
  let remaining = count;
  const take = (location: MechLocation, slot: number) => {
    const slots = allocation.get(location) ?? [];
    if (
      remaining > 0 &&
      slots.length < limit &&
      free.get(location)?.includes(slot) &&
      !slots.includes(slot)
    ) {
      slots.push(slot);
      allocation.set(location, slots);
      remaining--;
    }
  };
  for (const part of preferred)
    for (const slot of part.slots) take(part.location, slot);
  for (const location of allowed)
    for (const slot of free.get(location) ?? []) take(location, slot);
  // Insufficient capacity remains one wholly pending mount, never a truncated
  // saved allocation that would hydrate as a smaller material requirement.
  const parts =
    remaining === 0
      ? [...allocation].map(([location, slots]) => ({
          location,
          slots: slots.sort((a, b) => a - b),
        }))
      : [];
  return {
    ...mount,
    criticalSlots: count,
    location: parts[0]?.location,
    slots: parts[0]?.slots,
    splitSlots: undefined,
    spreadSlots: parts.slice(1),
  };
}
export function replaceMaterialMarkerAllocation(
  mount: IMountedEquipmentInstance,
  previous: readonly IMountedEquipmentInstance[],
  equipment: readonly IMountedEquipmentInstance[],
  context?: IMaterialMarkerPlacementContext,
): IMountedEquipmentInstance {
  const count =
    context?.tonnage === undefined
      ? mount.criticalSlots
      : getEquipmentCritEntries(
          mount.criticalSlots,
          isSuperHeavy(context.tonnage),
        );
  return allocateMaterialMarker(
    { ...mount, criticalSlots: count },
    previous.flatMap(getSlotParts),
    equipment,
    context,
  );
}
