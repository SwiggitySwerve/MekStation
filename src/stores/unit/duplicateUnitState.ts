/**
 * BattleMech Unit State Duplication Helper
 *
 * Builds an independent duplicate UnitState from an active Mech store snapshot:
 * - Reuses getEditableUnitSnapshot as the single owner of editable design fields
 *   (including lamType and originalBuildYear)
 * - Deep-clones all nested structures and remaps equipment instanceIds + ammo links
 * - Preserves loader-owned source context and diagnostics (bvContext,
 *   unrecoveredCriticalSlots, failedEquipment)
 * - Mints a fresh unit UUID, fresh timestamps, modified draft status, and drops
 *   library save receipts and originating definition provenance.
 *
 * @spec openspec/specs/unit-store-architecture/spec.md
 */

import type { IMechBVContext } from '@/services/construction/editableMechProjection';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { IMechCrewSeat } from '@/types/pilot/MechCrewSeats';
import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { ISerializedFluff } from '@/types/unit/UnitSerialization';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { getEditableUnitSnapshot } from '@/stores/unit/unitEditSnapshot';
import {
  generateUnitId,
  type ISelectionMemory,
  type UnitState,
} from '@/stores/unitState';
import { cloneSerializedStructure } from '@/utils/serialization/structureMetadata';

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

function cloneFluff(
  fluff: ISerializedFluff | undefined,
): ISerializedFluff | undefined {
  if (fluff === undefined) return undefined;
  return {
    ...fluff,
    ...(fluff.systemManufacturer !== undefined
      ? { systemManufacturer: { ...fluff.systemManufacturer } }
      : {}),
  };
}

function cloneCrewSeats(
  crewSeats: readonly IMechCrewSeat[] | undefined,
): readonly IMechCrewSeat[] | undefined {
  return crewSeats === undefined
    ? undefined
    : crewSeats.map((seat) => ({ ...seat }));
}

function cloneArmActuators(
  armActuators: ArmActuatorConfig | undefined,
): ArmActuatorConfig | undefined {
  if (armActuators === undefined) return undefined;
  return Object.fromEntries(
    Object.entries(armActuators).map(([location, config]) => [
      location,
      config ? { ...config } : config,
    ]),
  ) as ArmActuatorConfig;
}

function cloneMountedEquipmentWithFreshIds(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  const freshIds = equipment.map(() => generateUnitId());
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

function cloneUnrecoveredCriticalSlots(
  entries: readonly IUnrecoveredCriticalSlot[] | undefined,
): readonly IUnrecoveredCriticalSlot[] | undefined {
  return entries === undefined
    ? undefined
    : entries.map((entry) => ({ ...entry }));
}

function cloneBVContext(
  context: IMechBVContext | undefined,
): IMechBVContext | undefined {
  return context === undefined ? undefined : clonePlainValue(context);
}

/**
 * Build a complete, independent duplicate BattleMech UnitState.
 *
 * Preserves existing name semantics (`newName ?? "${sourceState.name} (Copy)"`),
 * mints a fresh unit ID, equipment instance IDs, and timestamps, marks the copy
 * as a modified unsaved draft, and omits `librarySave` and `sourceDefinition`.
 */
export function buildDuplicateUnitState(
  sourceState: UnitState,
  newName?: string,
): UnitState {
  const now = Date.now();
  const snapshot = getEditableUnitSnapshot(sourceState);
  const bvContext = cloneBVContext(sourceState.bvContext);
  const unrecoveredCriticalSlots = cloneUnrecoveredCriticalSlots(
    sourceState.unrecoveredCriticalSlots,
  );
  const failedEquipment =
    sourceState.failedEquipment && sourceState.failedEquipment.length > 0
      ? [...sourceState.failedEquipment]
      : undefined;

  return {
    ...snapshot,
    id: generateUnitId(),
    name: newName ?? `${sourceState.name} (Copy)`,
    fluff: cloneFluff(snapshot.fluff),
    crewSeats: cloneCrewSeats(snapshot.crewSeats),
    componentTechBases: { ...snapshot.componentTechBases },
    selectionMemory: cloneSelectionMemory(snapshot.selectionMemory),
    frankenStructure: cloneSerializedStructure(snapshot.frankenStructure),
    armorAllocation: { ...snapshot.armorAllocation },
    armActuators: cloneArmActuators(snapshot.armActuators),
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
