/**
 * Mounted Equipment Types
 *
 * Defines equipment instances mounted on a unit.
 * Each instance represents a single piece of equipment added to the unit.
 */

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { TechBase } from '@/types/enums/TechBase';

import type { IEquipmentItem } from './EquipmentItem';

import { EquipmentCategory } from './EquipmentCategory';

/** One location's contribution to a mounted item's critical allocation. */
export interface ICriticalSlotPart {
  readonly location: MechLocation;
  readonly slots: readonly number[];
}

/**
 * Mounted equipment instance on a unit
 *
 * Each instance represents a single piece of equipment added to the unit.
 * Multiple instances of the same equipment type can exist (e.g., 4 Medium Lasers).
 */
export interface IMountedEquipmentInstance {
  /** Unique instance identifier (generated when added) */
  readonly instanceId: string;
  /** Reference to equipment definition ID */
  readonly equipmentId: string;
  /** Display name of the equipment */
  readonly name: string;
  /** Equipment category for grouping */
  readonly category: EquipmentCategory;
  /** Weight in tons */
  readonly weight: number;
  /** Number of critical slots required */
  readonly criticalSlots: number;
  /** Heat generated (for weapons) */
  readonly heat: number;
  /** Tech base of the equipment */
  readonly techBase: TechBase;
  /** Location where equipment is placed (undefined = unallocated) */
  readonly location?: MechLocation;
  /** Critical slot indices in the location (undefined = unallocated) */
  readonly slots?: readonly number[];
  /** Split weapon's second location and slots (MtfFile.java:1086-1124) */
  readonly splitSlots?: ICriticalSlotPart;
  /** Additional locations of one spreadable mount (mass is charged once). */
  readonly spreadSlots?: readonly ICriticalSlotPart[];
  /** Whether mounted facing rear arc */
  readonly isRearMounted: boolean;
  /** Linked ammunition instance ID (for weapons that use ammo) */
  readonly linkedAmmoId?: string;
  /**
   * Whether this equipment can be removed via the loadout tray.
   * Configuration components (Endo Steel, Ferro-Fibrous, Jump Jets, etc.)
   * are managed via their respective tabs and cannot be removed directly.
   * Defaults to true for user-added equipment.
   */
  readonly isRemovable: boolean;
  /**
   * Whether this equipment is pod-mounted on an OmniMech.
   * Pod-mounted equipment can be swapped between configurations.
   * Fixed equipment (isOmniPodMounted: false) is part of the base chassis.
   * Only relevant when the unit's isOmni flag is true.
   */
  readonly isOmniPodMounted: boolean;
  /**
   * Actual crit entries consumed on a superheavy mech.
   * Equal to criticalSlots for standard mechs, ceil(criticalSlots / 2) for superheavy.
   * Only set when the unit is a superheavy mech.
   */
  readonly critEntries?: number;
  /** Design quirks of this mounted weapon; see serialization/designQuirks. */
  readonly weaponQuirks?: IMountedWeaponQuirks;
}

export interface IMountedWeaponQuirks {
  readonly ids: readonly string[];
  /** The weapon as a unit file names it. */
  readonly weapon: string;
  /** The item the quirks were given to. */
  readonly equipmentId: string;
  /** The unit file's `LOCATION:SLOT:WEAPON` entry, when it was read from one. */
  readonly key?: string;
}

export type IEquipmentSlotAllocation = Pick<
  IMountedEquipmentInstance,
  'location' | 'slots' | 'splitSlots' | 'spreadSlots'
>;

/**
 * Create a mounted equipment instance from an equipment item
 * @param item The equipment definition
 * @param instanceId Unique instance identifier
 * @param isRemovable Whether the equipment can be removed via the loadout tray (default: true)
 * @param isOmniPodMounted Whether the equipment is pod-mounted on an OmniMech (default: false)
 */
export function createMountedEquipment(
  item: IEquipmentItem,
  instanceId: string,
  isRemovable: boolean = true,
  isOmniPodMounted: boolean = false,
): IMountedEquipmentInstance {
  return {
    instanceId,
    equipmentId: item.id,
    name: item.name,
    category: item.category,
    weight: item.weight,
    criticalSlots: item.criticalSlots,
    heat: 'heat' in item ? (item as { heat: number }).heat : 0,
    techBase: item.techBase,
    location: undefined,
    slots: undefined,
    isRearMounted: false,
    linkedAmmoId: undefined,
    isRemovable,
    isOmniPodMounted,
  };
}

/**
 * Get equipment count by category
 */
export function getEquipmentByCategory(
  equipment: readonly IMountedEquipmentInstance[],
): Record<EquipmentCategory, IMountedEquipmentInstance[]> {
  const result = {} as Record<EquipmentCategory, IMountedEquipmentInstance[]>;

  // Initialize all categories with empty arrays
  for (const category of Object.values(EquipmentCategory)) {
    result[category] = [];
  }

  // Group equipment by category
  for (const item of equipment) {
    result[item.category].push(item);
  }

  return result;
}
