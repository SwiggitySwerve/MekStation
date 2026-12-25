/**
 * Displacement Utilities
 *
 * Detects equipment that must be unallocated when system configuration
 * changes require slots currently occupied by equipment.
 */

import type { CockpitType } from '@/types/construction/CockpitType';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';

// =============================================================================
// Types
// =============================================================================

/**
 * Result of displacement detection
 */
export interface DisplacementResult {
  /** Equipment instance IDs that need to be unallocated */
  readonly displacedEquipmentIds: readonly string[];
  /** Locations where displacement occurred */
  readonly affectedLocations: readonly MechLocation[];
}

// =============================================================================
// Slot Calculation Helpers
// =============================================================================

/**
 * Get the slot indices that will be occupied by system components for a given configuration.
 * This includes engine CT slots, gyro slots, and engine side torso slots.
 */
function getSystemSlotIndices(
  location: MechLocation,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
): Set<number> {
  return new Set(
    getFixedSlotNames(location, engineType, engineRating, gyroType).keys(),
  );
}

/**
 * Get the newly required slot indices when changing from one configuration to another.
 * Returns slots that are required by the NEW config but were NOT required by the OLD config.
 */
function getNewlyRequiredSlots(
  location: MechLocation,
  oldEngineType: EngineType,
  oldEngineRating: number,
  newEngineType: EngineType,
  newEngineRating: number,
  oldGyroType: GyroType,
  newGyroType: GyroType,
): Set<number> {
  const oldSlots = getSystemSlotIndices(
    location,
    oldEngineType,
    oldEngineRating,
    oldGyroType,
  );
  const newSlots = getSystemSlotIndices(
    location,
    newEngineType,
    newEngineRating,
    newGyroType,
  );

  // Find slots in new config that weren't in old config
  const newlyRequired = new Set<number>();
  newSlots.forEach((slot) => {
    if (!oldSlots.has(slot)) {
      newlyRequired.add(slot);
    }
  });

  return newlyRequired;
}

// =============================================================================
// Displacement Detection
// =============================================================================

/**
 * Find equipment that will be displaced when changing the engine type or rating
 * and/or the gyro type.
 *
 * Equipment is displaced if it occupies slots that the new configuration requires
 * for system components (engine, gyro) that weren't required by the old configuration.
 *
 * @param equipment - Current equipment list
 * @param oldEngineType - Current engine type
 * @param oldEngineRating - Current engine rating
 * @param newEngineType - New engine type to switch to
 * @param newEngineRating - New engine rating
 * @param oldGyroType - Current gyro type
 * @param newGyroType - New gyro type to switch to
 * @returns Displacement result with affected equipment IDs and locations
 */
export function getDisplacedEquipment(
  equipment: readonly IMountedEquipmentInstance[],
  oldEngineType: EngineType,
  oldEngineRating: number,
  newEngineType: EngineType,
  newEngineRating: number,
  oldGyroType: GyroType,
  newGyroType: GyroType,
): DisplacementResult {
  const displacedIds = new Set<string>();
  const affectedLocations = new Set<MechLocation>();

  // Check each location that can have variable system slots
  const locationsToCheck: MechLocation[] = [
    MechLocation.CENTER_TORSO,
    MechLocation.LEFT_TORSO,
    MechLocation.RIGHT_TORSO,
  ];

  for (const location of locationsToCheck) {
    const newlyRequired = getNewlyRequiredSlots(
      location,
      oldEngineType,
      oldEngineRating,
      newEngineType,
      newEngineRating,
      oldGyroType,
      newGyroType,
    );

    if (newlyRequired.size === 0) {
      continue;
    }

    // Find equipment with a part here (primary, split or spread) on a newly
    // required slot
    for (const eq of equipment) {
      const hit = getSlotParts(eq).some(
        (part) =>
          part.location === location &&
          part.slots.some((slot) => newlyRequired.has(slot)),
      );
      if (hit) {
        displacedIds.add(eq.instanceId);
        affectedLocations.add(location);
      }
    }
  }

  return {
    displacedEquipmentIds: Array.from(displacedIds),
    affectedLocations: Array.from(affectedLocations),
  };
}

/**
 * Find equipment displaced by a change of engine type or rating.
 *
 * @param equipment - Current equipment list
 * @param oldEngineType - Current engine type
 * @param oldEngineRating - Current engine rating
 * @param newEngineType - New engine type to switch to
 * @param newEngineRating - New engine rating
 * @param gyroType - Current gyro type (unchanged)
 * @returns Displacement result
 */
export function getEquipmentDisplacedByEngineChange(
  equipment: readonly IMountedEquipmentInstance[],
  oldEngineType: EngineType,
  oldEngineRating: number,
  newEngineType: EngineType,
  newEngineRating: number,
  gyroType: GyroType,
): DisplacementResult {
  return getDisplacedEquipment(
    equipment,
    oldEngineType,
    oldEngineRating,
    newEngineType,
    newEngineRating,
    gyroType,
    gyroType,
  );
}

/**
 * Find equipment displaced specifically by a gyro type change.
 *
 * @param equipment - Current equipment list
 * @param engineType - Current engine type (unchanged)
 * @param engineRating - Current engine rating (unchanged)
 * @param oldGyroType - Current gyro type
 * @param newGyroType - New gyro type to switch to
 * @returns Displacement result
 */
export function getEquipmentDisplacedByGyroChange(
  equipment: readonly IMountedEquipmentInstance[],
  engineType: EngineType,
  engineRating: number,
  oldGyroType: GyroType,
  newGyroType: GyroType,
): DisplacementResult {
  return getDisplacedEquipment(
    equipment,
    engineType,
    engineRating,
    engineType,
    engineRating,
    oldGyroType,
    newGyroType,
  );
}

/**
 * Equipment in slots a new cockpit needs and the old one left free: a small
 * cockpit takes the fourth head slot, a torso cockpit slots in the torsos.
 */
export function getEquipmentDisplacedByCockpitChange(
  {
    equipment,
    engineType,
    engineRating,
    gyroType,
    armActuators,
    cockpitType,
    configuration,
  }: Pick<
    UnitState,
    | 'equipment'
    | 'engineType'
    | 'engineRating'
    | 'gyroType'
    | 'armActuators'
    | 'cockpitType'
    | 'configuration'
  >,
  newCockpitType: CockpitType,
): readonly string[] {
  const fixed = (location: MechLocation, cockpit: CockpitType) =>
    getFixedSlotNames(
      location,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpit,
      configuration,
    );
  return equipment
    .filter((item) =>
      getSlotParts(item).some(({ location, slots }) => {
        const before = fixed(location, cockpitType);
        const after = fixed(location, newCockpitType);
        return slots.some((slot) => after.has(slot) && !before.has(slot));
      }),
    )
    .map(({ instanceId }) => instanceId);
}

/**
 * Apply displacement to equipment list - unallocate displaced equipment.
 *
 * @param equipment - Current equipment list
 * @param displacedIds - IDs of equipment to unallocate
 * @returns New equipment list with displaced items unallocated
 */
export function applyDisplacement(
  equipment: readonly IMountedEquipmentInstance[],
  displacedIds: readonly string[],
): IMountedEquipmentInstance[] {
  if (displacedIds.length === 0) {
    return equipment as IMountedEquipmentInstance[];
  }

  const displacedSet = new Set(displacedIds);

  return equipment.map((eq) =>
    displacedSet.has(eq.instanceId)
      ? {
          ...eq,
          location: undefined,
          slots: undefined,
          splitSlots: undefined,
          spreadSlots: undefined,
        }
      : eq,
  );
}
