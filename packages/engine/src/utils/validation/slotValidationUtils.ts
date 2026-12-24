import type { IEquipmentSlotAllocation } from '@/types/equipment/MountedEquipment';
/**
 * Slot Validation Utilities
 *
 * Pure functions for building per-location critical slot data for validation.
 * Extracts slot calculation logic from useUnitValidation hook.
 */
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { ISlotsByLocation } from '@/types/validation/UnitValidationInterfaces';

import {
  MechLocation,
  LOCATION_SLOT_COUNTS,
} from '@/types/construction/CriticalSlotAllocation';
import { representedCriticalSlots } from '@/utils/construction/slotOperations/parts';
import {
  getLocationsForConfiguration as getLocationsFromRegistry,
  BIPED_LOCATIONS,
} from '@/utils/mech/mechLocationRegistry';

/** Minimal allocation contract shared with placement and serialization. */
export type IEquipmentSlotInfo = IEquipmentSlotAllocation;

/**
 * Location display names for slot validation
 */
export const LOCATION_DISPLAY_NAMES: Record<MechLocation, string> = {
  [MechLocation.HEAD]: 'Head',
  [MechLocation.CENTER_TORSO]: 'Center Torso',
  [MechLocation.LEFT_TORSO]: 'Left Torso',
  [MechLocation.RIGHT_TORSO]: 'Right Torso',
  [MechLocation.LEFT_ARM]: 'Left Arm',
  [MechLocation.RIGHT_ARM]: 'Right Arm',
  [MechLocation.LEFT_LEG]: 'Left Leg',
  [MechLocation.RIGHT_LEG]: 'Right Leg',
  [MechLocation.CENTER_LEG]: 'Center Leg',
  [MechLocation.FRONT_LEFT_LEG]: 'Front Left Leg',
  [MechLocation.FRONT_RIGHT_LEG]: 'Front Right Leg',
  [MechLocation.REAR_LEFT_LEG]: 'Rear Left Leg',
  [MechLocation.REAR_RIGHT_LEG]: 'Rear Right Leg',
  [MechLocation.NOSE]: 'Nose',
  [MechLocation.LEFT_WING]: 'Left Wing',
  [MechLocation.RIGHT_WING]: 'Right Wing',
  [MechLocation.AFT]: 'Aft',
  [MechLocation.FUSELAGE]: 'Fuselage',
};

/**
 * Get applicable locations for a mech configuration
 *
 * Delegates to mechLocationRegistry for the location list.
 * Returns biped locations if configuration is undefined.
 *
 * @param configuration - Mech configuration type
 * @returns Array of MechLocation values applicable to the configuration
 */
export function getLocationsForConfiguration(
  configuration?: MechConfiguration,
): MechLocation[] {
  if (!configuration) {
    return BIPED_LOCATIONS;
  }
  return getLocationsFromRegistry(configuration);
}

/**
 * Build per-location slot usage data from equipment
 *
 * @param equipment - Array of mounted equipment instances
 * @param configuration - Mech configuration type
 * @returns Per-location slot usage data for validation
 */
export function buildSlotsByLocation(
  equipment: readonly IEquipmentSlotInfo[],
  configuration?: MechConfiguration,
): ISlotsByLocation {
  const slotsByLocation: ISlotsByLocation = {};

  // Get locations for this configuration
  const locations = getLocationsForConfiguration(configuration);

  // Initialize all locations with 0 used and max from LOCATION_SLOT_COUNTS
  for (const location of locations) {
    const maxSlots = LOCATION_SLOT_COUNTS[location] || 0;
    if (maxSlots > 0) {
      slotsByLocation[location] = {
        used: 0,
        max: maxSlots,
        displayName: LOCATION_DISPLAY_NAMES[location] || location,
      };
    }
  }

  // Two ammunition bins of a superheavy 'Mech can fill one slot between them.
  for (const [location, slots] of representedCriticalSlots(equipment)) {
    const usage = slotsByLocation[location];
    if (usage) slotsByLocation[location] = { ...usage, used: slots.size };
  }

  return slotsByLocation;
}

/**
 * Get the display name for a location
 *
 * @param location - MechLocation enum value
 * @returns Human-readable display name
 */
export function getLocationDisplayName(location: MechLocation): string {
  return LOCATION_DISPLAY_NAMES[location] || location;
}
