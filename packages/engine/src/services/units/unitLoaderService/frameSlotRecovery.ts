/** Endo Steel, Ferro-Fibrous and other type slots, read back from their cells. */
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { UnitState } from '@/unit-editor/unitState';
import type { KeptCell } from '@/utils/construction/slotOperations';

import { mapDonorStructureType } from '@/types/construction/InternalStructureType';
import { fillUnhittableSlots } from '@/utils/construction/slotOperations';
import { isSamePlace } from '@/utils/construction/slotOperations/splitAllocation';
import { frankenDonorTypeName } from '@/utils/construction/structureCalculations';
import {
  createFrameSlots,
  frameSlotTemplate,
  frameSlotToken,
  hasFixedFrameSlots,
} from '@/utils/equipment/frameSlots';

import type { ISerializedEquipmentPlacement } from './criticalSlotListedMounts';
import type {
  ICriticalSlotRecoveryInput,
  IRecognizedCriticalEntry,
} from './criticalSlotRecognitionTypes';

import { recoveredMountInstanceId } from './mountInstanceId';

/** A listed slot item is not in the catalog; its owner supplies its facts. */
export function restoreSerializedFrameSlot(
  source: ISerializedEquipmentPlacement,
  item: IMountedEquipmentInstance,
): IMountedEquipmentInstance {
  const template = frameSlotTemplate(source.id);
  return template
    ? {
        ...template,
        instanceId: item.instanceId,
        location: item.location,
        slots: item.slots,
      }
    : item;
}

/**
 * Stealth pairs an older save had shrunk to one slot, whole again: each goes to
 * its own place as Auto-Fill does it, or waits there without slots when it is
 * full. The mounts of the file itself stay as they are.
 */
export function wholeFrameSlots(
  equipment: readonly IMountedEquipmentInstance[],
  layout: Pick<
    UnitState,
    | 'engineType'
    | 'engineRating'
    | 'gyroType'
    | 'configuration'
    | 'armActuators'
    | 'cockpitType'
  >,
  keptCells: readonly KeptCell[],
): readonly IMountedEquipmentInstance[] {
  const short = new Set(
    equipment
      .filter(
        ({ equipmentId, criticalSlots, slots }) =>
          hasFixedFrameSlots(equipmentId) &&
          slots !== undefined &&
          slots.length > 0 &&
          slots.length < criticalSlots,
      )
      .map(({ instanceId }) => instanceId),
  );
  if (short.size === 0) return equipment;
  // A whole pair is at home before any shrunk one.
  const held = new Set<MechLocation>(
    equipment.flatMap(({ equipmentId, instanceId, location }) =>
      location && hasFixedFrameSlots(equipmentId) && !short.has(instanceId)
        ? [location]
        : [],
    ),
  );
  const loose = equipment.map((item) => {
    if (!short.has(item.instanceId) || !item.location) return item;
    // Auto-Fill had put several into one torso; only one of them is at home.
    const isHome = !held.has(item.location);
    held.add(item.location);
    return {
      ...item,
      location: isHome ? item.location : undefined,
      slots: undefined,
    };
  });
  const places = new Map(
    fillUnhittableSlots(
      loose,
      layout.engineType,
      layout.engineRating,
      layout.gyroType,
      layout.configuration,
      layout.armActuators,
      layout.cockpitType,
      keptCells,
    ).assignments.map((place) => [place.instanceId, place]),
  );
  return loose.map((item) => {
    const place = short.has(item.instanceId) && places.get(item.instanceId);
    return place
      ? { ...item, location: place.location, slots: place.slots }
      : item;
  });
}

/**
 * A FrankenMek's structure slots, each of its location's type. A donor keeps
 * the slots it had, so any number is right (MegaMek 48fcb2f64 Mek.java:798-800);
 * a cell of another type stays in the source cells.
 */
function recoverDonorSlots(
  { entry, unitEntries, reservedSlots }: ICriticalSlotRecoveryInput,
  structure: ISerializedStructure,
  keepable: (cells: readonly IRecognizedCriticalEntry[]) => boolean,
): readonly IMountedEquipmentInstance[] {
  return unitEntries.flatMap((cell) => {
    if (cell.kind !== entry.kind || cell.represented) return [];
    const { location, slot } = cell;
    const [template] = createFrameSlots('structure-marker', {
      internalStructureType: mapDonorStructureType(
        frankenDonorTypeName(structure, location),
      ),
    });
    if (
      !template ||
      cell.text !== frameSlotToken(template.equipmentId) ||
      reservedSlots?.get(location)?.has(slot) ||
      !keepable([cell])
    )
      return [];
    const place = { location, slots: [slot] };
    return [
      {
        ...template,
        instanceId: recoveredMountInstanceId(template.equipmentId, [place]),
        ...place,
      },
    ];
  });
}

/**
 * Every slot item of the live armor or structure type that the unit's cells
 * hold, when those cells and the items already listed are exactly the number
 * the type takes. Any other count stays in the source cells, with its notice.
 * `keepable` tells whether a save could write each cell back unchanged.
 */
export function recoverFrameSlots(
  input: ICriticalSlotRecoveryInput,
  keepable: (cells: readonly IRecognizedCriticalEntry[]) => boolean,
): readonly IMountedEquipmentInstance[] {
  const { entry, systems } = input;
  if (
    !systems ||
    (entry.kind !== 'armor-marker' && entry.kind !== 'structure-marker')
  )
    return [];
  if (entry.kind === 'structure-marker' && systems.frankenStructure)
    return recoverDonorSlots(input, systems.frankenStructure, keepable);
  const slots = createFrameSlots(entry.kind, systems);
  const token = slots[0] && frameSlotToken(slots[0].equipmentId);
  const cells = input.unitEntries.filter((cell) => cell.kind === entry.kind);
  const open = cells.filter((cell) => !cell.represented);
  if (
    open.some(
      (cell) =>
        cell.text !== token ||
        input.reservedSlots?.get(cell.location)?.has(cell.slot),
    ) ||
    !keepable(open)
  )
    return [];
  const recovered: IMountedEquipmentInstance[] = [];
  for (const slot of slots) {
    // Stealth takes two cells in each of its fixed locations.
    const own = open
      .filter(
        (cell) => !slot.location || isSamePlace(slot.location, cell.location),
      )
      .slice(0, slot.criticalSlots);
    const [first] = own;
    if (!first || own.length !== slot.criticalSlots) continue;
    for (const cell of own) open.splice(open.indexOf(cell), 1);
    const place = {
      location: first.location,
      slots: own.map((cell) => cell.slot),
    };
    recovered.push({
      ...slot,
      instanceId: recoveredMountInstanceId(slot.equipmentId, [place]),
      ...place,
    });
  }
  const listed = input.equipment.filter(
    ({ equipmentId }) => equipmentId === slots[0]?.equipmentId,
  );
  return open.length === 0 && listed.length + recovered.length === slots.length
    ? recovered
    : [];
}
