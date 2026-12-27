import type { IEquipmentTechSide } from '@/utils/equipment/equipmentTechSide';

import { MechLocation } from '@/types/construction';
import { EquipmentCategory } from '@/types/equipment';

export interface LoadoutEquipmentItem {
  instanceId: string;
  equipmentId: string;
  name: string;
  category: EquipmentCategory;
  weight: number;
  criticalSlots: number;
  heat?: number;
  damage?: number | string;
  ranges?: {
    minimum: number;
    short: number;
    medium: number;
    long: number;
  };
  isAllocated: boolean;
  location?: string;
  /** The other locations of an item that fills slots in several. */
  otherLocations?: readonly string[];
  isRemovable: boolean;
  isOmniPodMounted?: boolean;
  /** Whether this weapon is compatible with a Targeting Computer */
  targetingComputerCompatible?: boolean;
  /** Set when another technology has an item of the same name. */
  techTwin?: IEquipmentTechSide;
}

export interface AvailableLocation {
  location: MechLocation;
  label: string;
  availableSlots: number;
  canFit: boolean;
  reason?: string;
}

export interface GlobalLoadoutTrayProps {
  equipment: LoadoutEquipmentItem[];
  equipmentCount: number;
  onRemoveEquipment: (instanceId: string) => void;
  onBrowseEquipment?: () => void;
  onRemoveAllEquipment: () => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  selectedEquipmentId?: string | null;
  onSelectEquipment?: (instanceId: string | null) => void;
  onUnassignEquipment?: (instanceId: string) => void;
  onQuickAssign?: (instanceId: string, location: MechLocation) => void;
  availableLocations?: AvailableLocation[];
  getAvailableLocationsForEquipment?: (
    instanceId: string,
  ) => AvailableLocation[];
  isOmni?: boolean;
  className?: string;
}
