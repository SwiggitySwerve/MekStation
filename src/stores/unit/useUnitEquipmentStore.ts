/**
 * Unit Equipment Store Slice
 *
 * Equipment add/remove/mount actions for the unit store.
 * Handles targeting computer recalculation on weapon changes.
 */

import type {
  ICriticalSlotPart,
  IEquipmentSlotAllocation,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import type { UnitEquipmentActions } from '@/unit-editor/unitEquipmentTypes';
import type { UnitState } from '@/unit-editor/unitState';
import type { SlotAssignment } from '@/utils/construction/slotOperations';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { IEquipmentItem } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import {
  clearMountedEquipment,
  linkMountedAmmo,
  removeMountedEquipment,
  retainMountedEquipment,
  updateMountedEquipment,
} from '@/unit-editor/equipmentStoreActions';
import {
  createCalculatedEquipment,
  recalculateTargetingComputers,
} from '@/unit-editor/unitEquipmentAddition';
import {
  canChangeEquipmentMount,
  hasFixedOmniMountConflict,
  isFixedOmniEquipment,
} from '@/utils/construction/equipmentMutationPolicy';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { keptSlotsAt } from '@/utils/construction/slotOperations/queries';
import { hasFixedFrameSlots } from '@/utils/equipment/frameSlots';
import { logger } from '@/utils/logger';
import { generateUUID } from '@/utils/uuid';

import type { UnitSliceGetFn, UnitSliceSetFn } from './unitSliceTypes';

import { previewCatalogEquipmentPlacement } from './catalogEquipmentPlacement';

/** Whether it would cover a slot that is not free to take: a source cell the
 * editor only reads, or fixed equipment of an OmniMech. */
function coversKeptSlot(
  state: UnitState,
  allocation: IEquipmentSlotAllocation,
): boolean {
  const kept = keptSourceCells(state);
  if (
    getSlotParts(allocation).some(({ location, slots }) =>
      keptSlotsAt(kept, location).some((slot) => slots.includes(slot)),
    )
  )
    return true;
  if (!state.isOmni) return false;
  const occupied = state.equipment.flatMap((item) =>
    getSlotParts(item).map((part) => ({ ...item, ...part })),
  );
  return getSlotParts(allocation).some((part) =>
    hasFixedOmniMountConflict(
      state.isOmni,
      occupied,
      part.location,
      part.slots,
    ),
  );
}

/** A Stealth pair keeps its place, so it can only return there. */
function withoutLocation(
  item: IMountedEquipmentInstance,
): IMountedEquipmentInstance {
  return {
    ...item,
    location: hasFixedFrameSlots(item.equipmentId) ? item.location : undefined,
    slots: undefined,
    splitSlots: undefined,
    spreadSlots: undefined,
  };
}

export function createEquipmentSlice(
  set: UnitSliceSetFn,
  get: UnitSliceGetFn,
): UnitEquipmentActions {
  return {
    addEquipment: (item: IEquipmentItem) => {
      const instanceId = generateUUID();
      let mountedEquipment = createMountedEquipment(item, instanceId);
      try {
        mountedEquipment = createCalculatedEquipment(item, instanceId, get());
      } catch {
        logger.warn(
          `Variable equipment calculation failed for ${item.variableEquipmentId}`,
        );
      }
      set((state) => ({
        equipment: recalculateTargetingComputers([
          ...state.equipment,
          mountedEquipment,
        ]),
        isModified: true,
        lastModifiedAt: Date.now(),
      }));
      return instanceId;
    },

    addEquipmentAtLocation: (item, location) => {
      const preview = previewCatalogEquipmentPlacement(item, get());
      const option = preview.locations.find(
        (candidate) => candidate.location === location,
      );
      if (!preview.equipment || !option?.assignment) {
        return {
          success: false,
          error:
            preview.error ??
            option?.reason ??
            'This location is unavailable for the current unit.',
        };
      }
      const instanceId = generateUUID();
      const mountedEquipment = {
        ...preview.equipment,
        instanceId,
        location,
        slots: option.assignment.slots,
        spreadSlots: option.assignment.spreadSlots,
      };
      set((state) => ({
        equipment: recalculateTargetingComputers([
          ...state.equipment,
          mountedEquipment,
        ]),
        isModified: true,
        lastModifiedAt: Date.now(),
      }));
      return { success: true, instanceId };
    },

    removeEquipment: (instanceId: string) =>
      set((state) => {
        const item = state.equipment.find((e) => e.instanceId === instanceId);
        if (!item || isFixedOmniEquipment(state.isOmni, item)) return state;
        const removed = removeMountedEquipment(
          state,
          instanceId,
          (e) => e.instanceId,
        );
        return {
          ...removed,
          equipment: recalculateTargetingComputers(removed.equipment),
        };
      }),

    updateEquipmentLocation: (
      instanceId: string,
      location: MechLocation,
      slots: readonly number[],
      splitSlots?: ICriticalSlotPart,
      spreadSlots?: readonly ICriticalSlotPart[],
    ) =>
      set((state) => {
        const item = state.equipment.find((e) => e.instanceId === instanceId);
        if (
          !item ||
          !canChangeEquipmentMount(state.isOmni, item) ||
          coversKeptSlot(state, {
            location,
            slots,
            splitSlots,
            spreadSlots,
          })
        )
          return state;
        return updateMountedEquipment(
          state,
          instanceId,
          (e) => e.instanceId,
          (e) => ({
            ...e,
            location,
            slots,
            splitSlots,
            spreadSlots,
          }),
        );
      }),

    bulkUpdateEquipmentLocations: (updates: readonly SlotAssignment[]) =>
      set((state) => {
        const updateMap = new Map(updates.map((u) => [u.instanceId, u]));
        if (
          state.equipment.some((item) => {
            const update = updateMap.get(item.instanceId);
            return (
              update &&
              canChangeEquipmentMount(state.isOmni, item) &&
              coversKeptSlot(state, update)
            );
          })
        )
          return state;
        let changed = false;
        const equipment = state.equipment.map((e) => {
          const update = updateMap.get(e.instanceId);
          if (!update || !canChangeEquipmentMount(state.isOmni, e)) return e;
          changed = true;
          return {
            ...e,
            location: update.location,
            slots: update.slots,
            splitSlots: update.splitSlots,
            spreadSlots: update.spreadSlots,
          };
        });
        if (!changed) return state;
        return {
          equipment,
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    clearEquipmentLocation: (instanceId: string) =>
      set((state) => {
        const item = state.equipment.find((e) => e.instanceId === instanceId);
        if (!item || !canChangeEquipmentMount(state.isOmni, item)) return state;
        return updateMountedEquipment(
          state,
          instanceId,
          (e) => e.instanceId,
          withoutLocation,
        );
      }),

    resetEquipmentLocations: () =>
      set((state) => {
        const moves = (item: IMountedEquipmentInstance) =>
          item.location !== undefined &&
          (item.slots !== undefined || !hasFixedFrameSlots(item.equipmentId)) &&
          canChangeEquipmentMount(state.isOmni, item);
        if (!state.equipment.some(moves)) return state;
        return {
          equipment: state.equipment.map((item) =>
            moves(item) ? withoutLocation(item) : item,
          ),
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    setEquipmentRearMounted: (instanceId: string, isRearMounted: boolean) =>
      set((state) =>
        updateMountedEquipment(
          state,
          instanceId,
          (e) => e.instanceId,
          (e) => ({ ...e, isRearMounted }),
        ),
      ),

    linkAmmo: (weaponInstanceId: string, ammoInstanceId: string | undefined) =>
      set((state) =>
        linkMountedAmmo(
          state,
          weaponInstanceId,
          ammoInstanceId,
          (e) => e.instanceId,
        ),
      ),

    clearAllEquipment: () =>
      set((state) => {
        const equipment = retainMountedEquipment(
          state.equipment,
          (e) => !e.isRemovable || isFixedOmniEquipment(state.isOmni, e),
          (e) => e.instanceId,
        );
        return equipment.length === state.equipment.length
          ? state
          : clearMountedEquipment(equipment);
      }),
  };
}
