import type { UnitState } from '@/stores/unitState';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { matchSourceMounts } from '@/services/construction/editableMechProjection';
import { getMTFCriticalSlotSystemIdentity } from '@/services/conversion/MTFVocabulary';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotEquipment';
import {
  getMountedEquipmentSourceToken,
  parseCriticalSlotToken,
} from '@/services/units/unitLoaderService/equipmentResolution';
import {
  LOCATION_SLOT_COUNTS,
  MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { GyroType, getGyroDefinition } from '@/types/construction/GyroType';
import { getLocationsForConfig } from '@/types/construction/MechConfigurationSystem';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';

/** System identity of a topology fixed-slot name; topology names gyros by definition. */
export function getFixedSlotIdentity(
  name: string,
  gyroType: GyroType,
): string | undefined {
  return name === getGyroDefinition(gyroType)?.name
    ? 'gyro'
    : getMTFCriticalSlotSystemIdentity(name);
}

/** Save source evidence only while the selected systems still name that layout. */
export function preserveSourceSystemCells(
  state: UnitState,
  result: Record<string, (string | null)[]>,
): void {
  const context = state.bvContext;
  if (!context) return;
  const { source, types } = context;
  const sameFrame =
    source.configuration === state.configuration &&
    source.tonnage === state.tonnage;
  const sameLayout =
    sameFrame &&
    types.engineType === state.engineType &&
    source.engine?.rating === state.engineRating &&
    types.gyroType === state.gyroType &&
    types.cockpitType === state.cockpitType;
  const occupied = new Map<MechLocation, Set<number>>();
  for (const item of state.equipment) {
    for (const part of getSlotParts(item)) {
      const slots = occupied.get(part.location) ?? new Set<number>();
      part.slots.forEach((slot) => slots.add(slot));
      occupied.set(part.location, slots);
    }
  }
  for (const location of getLocationsForConfig(state.configuration)) {
    const entries = getCriticalSlotsForLocation(source.criticalSlots, location);
    if (!entries) continue;
    const fixed = getFixedSlotNames(
      location,
      state.engineType,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.configuration,
    );
    entries.forEach((token, index) => {
      if (
        !token ||
        index >= LOCATION_SLOT_COUNTS[location] ||
        occupied.get(location)?.has(index)
      )
        return;
      const parsed = parseCriticalSlotToken(token);
      const identity = getMTFCriticalSlotSystemIdentity(parsed.lookupToken);
      if (!identity) return;
      const engine = identity === 'engine';
      if (engine && !sameLayout) return;
      if (!engine) {
        // Limb topology is independent of engine/gyro/cockpit selections.
        const torsoOrHead =
          location === MechLocation.HEAD ||
          location === MechLocation.CENTER_TORSO ||
          location === MechLocation.LEFT_TORSO ||
          location === MechLocation.RIGHT_TORSO;
        if (!sameFrame || (torsoOrHead && !sameLayout)) return;
        const current = fixed.get(index);
        if (
          current === undefined ||
          identity !== getFixedSlotIdentity(current, state.gyroType)
        )
          return;
      }
      const slots = (result[location] ??= Array.from(
        { length: LOCATION_SLOT_COUNTS[location] },
        () => null,
      ));
      slots[index] = token;
    });
  }
}

/** Keep source mounting facts only on that surviving mount's original cell. */
function getMountedSourceCellToken(
  state: UnitState,
  mount: IMountedEquipmentInstance,
  location: MechLocation,
  slot: number,
  sourceToken: string | null | undefined,
): string | undefined {
  if (!sourceToken) return undefined;
  const originals = state.bvContext?.equipment ?? [];
  const original =
    originals[
      matchSourceMounts(originals, state.equipment, getSlotParts).indexOf(mount)
    ];
  if (
    !original ||
    !getSlotParts(original).some(
      (part) => part.location === location && part.slots.includes(slot),
    )
  )
    return undefined;
  return getMountedEquipmentSourceToken(
    mount,
    sourceToken,
    state.techBase,
    state.techBaseMode,
  );
}

/** Retain armor without replacing the writer's existing equipment spelling. */
export function getMountedSourceArmorSuffix(
  state: UnitState,
  mount: IMountedEquipmentInstance,
  location: MechLocation,
  slot: number,
): string {
  const sourceToken = getCriticalSlotsForLocation(
    state.bvContext?.source.criticalSlots,
    location,
  )?.[slot];
  if (!sourceToken || !parseCriticalSlotToken(sourceToken).isArmored) return '';
  return getMountedSourceCellToken(state, mount, location, slot, sourceToken)
    ? ' (ARMORED)'
    : '';
}

/** The projection clears source rear markers when a mount's live flag changes. */
export function getMountedRearSuffix(
  state: UnitState,
  mount: IMountedEquipmentInstance,
  location: MechLocation,
  slot: number,
  projectedToken: string | null | undefined,
): string {
  if (mount.isRearMounted) return ' (R)';
  const token = getMountedSourceCellToken(
    state,
    mount,
    location,
    slot,
    projectedToken,
  );
  return token && parseCriticalSlotToken(token).isRearMounted ? ' (R)' : '';
}
