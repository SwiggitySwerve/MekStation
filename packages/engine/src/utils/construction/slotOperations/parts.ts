import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type {
  ICriticalSlotPart,
  IEquipmentSlotAllocation,
} from '@/types/equipment/MountedEquipment';

/** Every location occupied by one mount, including split and spreadable parts. */
export function getSlotParts(
  item: IEquipmentSlotAllocation,
): readonly ICriticalSlotPart[] {
  return [
    ...(item.location
      ? [{ location: item.location, slots: item.slots ?? [] }]
      : []),
    ...(item.splitSlots ? [item.splitSlots] : []),
    ...(item.spreadSlots ?? []),
  ];
}

export function claimedSlotsFor(
  claimed: Map<MechLocation, Set<number>>,
  location: MechLocation,
): Set<number> {
  const existing = claimed.get(location);
  if (existing) return existing;
  const created = new Set<number>();
  claimed.set(location, created);
  return created;
}

/** Includes split and spreadable cells when checking source-only equipment. */
export function representedCriticalSlots(
  equipment: readonly IEquipmentSlotAllocation[],
): ReadonlyMap<MechLocation, ReadonlySet<number>> {
  const represented = new Map<MechLocation, Set<number>>();
  for (const item of equipment) {
    for (const part of getSlotParts(item)) {
      const slots = claimedSlotsFor(represented, part.location);
      part.slots.forEach((slot) => slots.add(slot));
    }
  }
  return represented;
}
