import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { IEquipmentSlotAllocation } from '@/types/equipment/MountedEquipment';

export interface SlotAssignment extends IEquipmentSlotAllocation {
  readonly instanceId: string;
  readonly location: MechLocation;
  readonly slots: readonly number[];
}

/** A source cell the editor only reads; automatic placement leaves it alone. */
export interface KeptCell {
  readonly location: MechLocation;
  readonly slot: number;
}

export interface SlotOperationResult {
  readonly assignments: readonly SlotAssignment[];
  readonly unassigned: readonly string[];
}
