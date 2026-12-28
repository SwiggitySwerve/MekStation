import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { getEditableUnitSnapshot } from '@/unit-editor/unitEditSnapshot';
import { type ISelectionMemory, type UnitState } from '@/unit-editor/unitState';
import { cloneSerializedStructure } from '@/utils/serialization/structureMetadata';
import { generateUUID } from '@/utils/uuid';

function clonePlainValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => clonePlainValue(item)) as T;
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, clonePlainValue(item)]),
    ) as T;
  }
  return value;
}

/** A category missing from an older draft becomes an empty one. */
function cloneSelectionMemory(memory: ISelectionMemory): ISelectionMemory {
  return {
    engine: { ...memory.engine },
    gyro: { ...memory.gyro },
    structure: { ...memory.structure },
    cockpit: { ...memory.cockpit },
    heatSink: { ...memory.heatSink },
    armor: { ...memory.armor },
  };
}

function cloneMountedEquipmentWithFreshIds(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  const freshIds = equipment.map(() => generateUUID());
  const idMap = new Map<string, string>();
  equipment.forEach((item, index) => {
    if (!idMap.has(item.instanceId)) {
      idMap.set(item.instanceId, freshIds[index]);
    }
  });
  return equipment.map((item, index) => {
    const { linkedAmmoId: sourceLinkedAmmoId, ...rest } = item;
    const remappedLinkedAmmoId =
      sourceLinkedAmmoId !== undefined
        ? idMap.get(sourceLinkedAmmoId)
        : undefined;
    return {
      ...rest,
      instanceId: freshIds[index],
      ...(item.slots !== undefined ? { slots: [...item.slots] } : {}),
      ...(item.splitSlots !== undefined
        ? {
            splitSlots: {
              location: item.splitSlots.location,
              slots: [...item.splitSlots.slots],
            },
          }
        : {}),
      ...(item.spreadSlots !== undefined
        ? {
            spreadSlots: item.spreadSlots.map((part) => ({
              location: part.location,
              slots: [...part.slots],
            })),
          }
        : {}),
      ...(remappedLinkedAmmoId !== undefined
        ? { linkedAmmoId: remappedLinkedAmmoId }
        : {}),
    };
  });
}

/**
 * Build a complete, independent duplicate BattleMech UnitState.
 *
 * Preserves existing name semantics (`newName ?? "${sourceState.name} (Copy)"`),
 * mints a fresh unit ID, equipment instance IDs, and timestamps, marks the copy
 * as a modified unsaved draft, and omits `librarySave` and `sourceDefinition`.
 * Loader-owned context and diagnostics are preserved.
 */
export function buildDuplicateUnitState(
  sourceState: UnitState,
  newName?: string,
): UnitState {
  const now = Date.now();
  const snapshot = getEditableUnitSnapshot(sourceState);
  const bvContext = clonePlainValue(sourceState.bvContext);
  const unrecoveredCriticalSlots = clonePlainValue(
    sourceState.unrecoveredCriticalSlots,
  );
  const failedEquipment =
    sourceState.failedEquipment && sourceState.failedEquipment.length > 0
      ? [...sourceState.failedEquipment]
      : undefined;

  return {
    ...snapshot,
    id: generateUUID(),
    name: newName ?? `${sourceState.name} (Copy)`,
    fluff: clonePlainValue(snapshot.fluff),
    crewSeats: clonePlainValue(snapshot.crewSeats),
    componentTechBases: { ...snapshot.componentTechBases },
    selectionMemory: cloneSelectionMemory(snapshot.selectionMemory),
    frankenStructure: cloneSerializedStructure(snapshot.frankenStructure),
    armorAllocation: { ...snapshot.armorAllocation },
    armActuators: clonePlainValue(snapshot.armActuators),
    equipment: cloneMountedEquipmentWithFreshIds(snapshot.equipment),
    ...(bvContext !== undefined ? { bvContext } : {}),
    ...(unrecoveredCriticalSlots !== undefined
      ? { unrecoveredCriticalSlots }
      : {}),
    ...(failedEquipment !== undefined ? { failedEquipment } : {}),
    isModified: true,
    createdAt: now,
    lastModifiedAt: now,
  };
}
