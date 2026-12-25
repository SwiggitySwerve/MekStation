/** Endo Steel, Ferro-Fibrous and other type slots, read back from their cells. */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import {
  createFrameSlots,
  frameSlotTemplate,
  frameSlotToken,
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
      .filter((cell) => !slot.location || cell.location === slot.location)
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
