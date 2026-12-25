import type { EquipmentCategory } from '@/types/equipment';

import { MechLocation } from '@/types/construction';

interface SlotDetails {
  index: number;
  name?: string;
  equipmentId?: string;
  isFirstSlot?: boolean;
  isLastSlot?: boolean;
  totalSlots?: number;
  isOmniPodMounted?: boolean;
  /** The second ammunition bin sharing a superheavy slot. */
  secondary?: SlotContent;
}

export type SlotContent = SlotDetails &
  (
    | { type: 'empty' | 'system' }
    // The item's own category, which also colours it in the loadout.
    | { type: 'equipment'; category: EquipmentCategory }
  );

export interface CritEntry {
  index: number;
  primary: SlotContent;
  secondary?: SlotContent;
  isDoubleSlot: boolean;
}

export function slotsToCritEntries(
  slots: SlotContent[],
  isSuperheavy: boolean = false,
): CritEntry[] {
  return slots.map((slot) => ({
    index: slot.index,
    primary: slot,
    secondary: slot.secondary,
    isDoubleSlot: isSuperheavy,
  }));
}

export interface LocationData {
  location: MechLocation;
  slots: SlotContent[];
  entries: CritEntry[];
  isSuperheavy: boolean;
}

/**
 * Occupied rows in a location, fixed systems included: the "8 / 12" count in
 * the wide location headers and the phone location pills.
 */
export function countOccupiedEntries(entries: readonly CritEntry[]): number {
  return entries.filter(
    (entry) =>
      entry.primary.type !== 'empty' ||
      (entry.secondary !== undefined && entry.secondary.type !== 'empty'),
  ).length;
}
