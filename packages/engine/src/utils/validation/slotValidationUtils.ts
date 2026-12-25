import type { IEquipmentSlotAllocation } from '@/types/equipment/MountedEquipment';
/**
 * Slot Validation Utilities
 *
 * Pure functions for building per-location critical slot data for validation.
 * Extracts slot calculation logic from useUnitValidation hook.
 */
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { ISlotsByLocation } from '@/types/validation/UnitValidationInterfaces';

import { LOCATION_SLOT_COUNTS } from '@/types/construction/CriticalSlotAllocation';
import { representedCriticalSlots } from '@/utils/construction/slotOperations/parts';
import {
  getLocationsForConfiguration,
  BIPED_LOCATIONS,
} from '@/utils/mech/mechLocationRegistry';

/**
 * Build per-location slot usage data from equipment
 *
 * @param equipment - Array of mounted equipment instances
 * @param configuration - Mech configuration type
 * @returns Per-location slot usage data for validation
 */
export function buildSlotsByLocation(
  equipment: readonly IEquipmentSlotAllocation[],
  configuration?: MechConfiguration,
): ISlotsByLocation {
  const slotsByLocation: ISlotsByLocation = {};

  // An undefined configuration counts as biped.
  const locations = configuration
    ? getLocationsForConfiguration(configuration)
    : BIPED_LOCATIONS;

  // Initialize all locations with 0 used and max from LOCATION_SLOT_COUNTS
  for (const location of locations) {
    const maxSlots = LOCATION_SLOT_COUNTS[location] || 0;
    if (maxSlots > 0) {
      slotsByLocation[location] = {
        used: 0,
        max: maxSlots,
        displayName: location,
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
