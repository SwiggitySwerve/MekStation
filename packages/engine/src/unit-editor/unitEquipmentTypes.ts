import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { IEquipmentItem } from '@/types/equipment';
import type { ICriticalSlotPart } from '@/types/equipment/MountedEquipment';
import type { SlotAssignment } from '@/utils/construction/slotOperations';

export type AddEquipmentAtLocationResult =
  | { readonly success: true; readonly instanceId: string }
  | { readonly success: false; readonly error: string };

export interface UnitEquipmentActions {
  addEquipment: (item: IEquipmentItem) => string;
  addEquipmentAtLocation: (
    item: IEquipmentItem,
    location: MechLocation,
  ) => AddEquipmentAtLocationResult;
  removeEquipment: (instanceId: string) => void;
  updateEquipmentLocation: (
    instanceId: string,
    location: MechLocation,
    slots: readonly number[],
    splitSlots?: ICriticalSlotPart,
    spreadSlots?: readonly ICriticalSlotPart[],
  ) => void;
  bulkUpdateEquipmentLocations: (updates: readonly SlotAssignment[]) => void;
  clearEquipmentLocation: (instanceId: string) => void;
  /** Unassigns every item that may move, as one undo step. */
  resetEquipmentLocations: () => void;
  setEquipmentRearMounted: (instanceId: string, isRearMounted: boolean) => void;
  linkAmmo: (
    weaponInstanceId: string,
    ammoInstanceId: string | undefined,
  ) => void;
  clearAllEquipment: () => void;
}
