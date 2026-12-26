import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  getLocationsForConfig,
  getLocationSlotCount,
  MechConfiguration,
} from '@/types/construction/MechConfigurationSystem';
import { hasFixedFrameSlots } from '@/utils/equipment/frameSlots';
import { itemAt } from '@/utils/indexed';

import type { ArmActuatorConfig } from './topology';
import type { KeptCell, SlotAssignment, SlotOperationResult } from './types';

import { getAvailableSlotIndices, isUnhittableEquipment } from './queries';
import { isSamePlace } from './splitAllocation';
import { findContiguousSlotStarts } from './topology';

const FILL_LOCATION_PAIRS: readonly (readonly [MechLocation, MechLocation])[] =
  [
    [MechLocation.LEFT_TORSO, MechLocation.RIGHT_TORSO],
    [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM],
    [MechLocation.LEFT_LEG, MechLocation.RIGHT_LEG],
    [MechLocation.FRONT_LEFT_LEG, MechLocation.FRONT_RIGHT_LEG],
    [MechLocation.REAR_LEFT_LEG, MechLocation.REAR_RIGHT_LEG],
  ];

const FILL_SINGLE_LOCATIONS: readonly MechLocation[] = [
  MechLocation.CENTER_LEG,
  MechLocation.CENTER_TORSO,
  MechLocation.HEAD,
];

type AvailableSlotsByLocation = Map<MechLocation, number[]>;

export function getUnallocatedUnhittables(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  return equipment.filter(
    (eq) =>
      isUnhittableEquipment(eq) &&
      (eq.location === undefined ||
        (hasFixedFrameSlots(eq.equipmentId) && !eq.slots?.length)),
  );
}

function createAvailableSlotsByLocation(
  equipment: readonly IMountedEquipmentInstance[],
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  configuration: MechConfiguration,
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  keptCells?: readonly KeptCell[],
): AvailableSlotsByLocation {
  const availableByLocation: AvailableSlotsByLocation = new Map();
  for (const location of getLocationsForConfig(configuration)) {
    const slotCount = getLocationSlotCount(location, configuration);
    availableByLocation.set(
      location,
      getAvailableSlotIndices(
        location,
        engineType,
        engineRating,
        gyroType,
        equipment,
        armActuators,
        cockpitType,
        configuration,
        keptCells,
      ).filter((index) => index < slotCount),
    );
  }
  return availableByLocation;
}

function assignToLocation(
  eq: IMountedEquipmentInstance,
  location: MechLocation,
  availableByLocation: AvailableSlotsByLocation,
  assignments: SlotAssignment[],
): boolean {
  const available = availableByLocation.get(location) || [];
  if (available.length === 0) return false;

  const slot = available.shift()!;
  assignments.push({
    instanceId: eq.instanceId,
    location,
    slots: [slot],
  });
  return true;
}

function choosePairedLocation(
  availableByLocation: AvailableSlotsByLocation,
  leftLoc: MechLocation,
  rightLoc: MechLocation,
  useLeft: boolean,
): MechLocation | undefined {
  const preferred = useLeft ? [leftLoc, rightLoc] : [rightLoc, leftLoc];
  return preferred.find(
    (location) => (availableByLocation.get(location) || []).length > 0,
  );
}

/** Stealth takes a pair of slots in each arm, leg and side torso (on a
 * four-legged 'Mech each leg and side torso). A pair returns to its own place;
 * one from an older save without a place takes one that has none. */
function fillFixedPlaces(
  unhittables: readonly IMountedEquipmentInstance[],
  equipment: readonly IMountedEquipmentInstance[],
  configuration: MechConfiguration,
  availableByLocation: AvailableSlotsByLocation,
  assignments: SlotAssignment[],
): void {
  const held = equipment.flatMap((eq) =>
    eq.location && hasFixedFrameSlots(eq.equipmentId) ? [eq.location] : [],
  );
  for (const eq of unhittables) {
    const location = getLocationsForConfig(configuration).find((candidate) =>
      eq.location
        ? isSamePlace(eq.location, candidate)
        : !FILL_SINGLE_LOCATIONS.includes(candidate) &&
          !held.some((place) => isSamePlace(place, candidate)),
    );
    if (!location) continue;
    const available = availableByLocation.get(location) ?? [];
    const start = findContiguousSlotStarts(available, eq.criticalSlots)[0];
    if (start === undefined) continue;
    held.push(location);
    assignments.push({
      instanceId: eq.instanceId,
      location,
      slots: available.splice(available.indexOf(start), eq.criticalSlots),
    });
  }
}

function fillPairedLocations(
  unhittables: readonly IMountedEquipmentInstance[],
  startIndex: number,
  availableByLocation: AvailableSlotsByLocation,
  assignments: SlotAssignment[],
): number {
  let unhittableIndex = startIndex;

  for (const [leftLoc, rightLoc] of FILL_LOCATION_PAIRS) {
    let useLeft = true;

    while (unhittableIndex < unhittables.length) {
      const location = choosePairedLocation(
        availableByLocation,
        leftLoc,
        rightLoc,
        useLeft,
      );
      if (location === undefined) break;

      assignToLocation(
        itemAt(unhittables, unhittableIndex),
        location,
        availableByLocation,
        assignments,
      );

      unhittableIndex++;
      useLeft = !useLeft;
    }
  }

  return unhittableIndex;
}

function fillSingleLocations(
  unhittables: readonly IMountedEquipmentInstance[],
  startIndex: number,
  availableByLocation: AvailableSlotsByLocation,
  assignments: SlotAssignment[],
): number {
  let unhittableIndex = startIndex;

  for (const loc of FILL_SINGLE_LOCATIONS) {
    while (
      unhittableIndex < unhittables.length &&
      assignToLocation(
        itemAt(unhittables, unhittableIndex),
        loc,
        availableByLocation,
        assignments,
      )
    ) {
      unhittableIndex++;
    }
  }

  return unhittableIndex;
}

export function fillUnhittableSlots(
  equipment: readonly IMountedEquipmentInstance[],
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  configuration: MechConfiguration = MechConfiguration.BIPED,
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  keptCells?: readonly KeptCell[],
): SlotOperationResult {
  const assignments: SlotAssignment[] = [];

  const unallocated = getUnallocatedUnhittables(equipment);
  if (unallocated.length === 0) {
    return { assignments, unassigned: [] };
  }

  const availableByLocation = createAvailableSlotsByLocation(
    equipment,
    engineType,
    engineRating,
    gyroType,
    configuration,
    armActuators,
    cockpitType,
    keptCells,
  );
  const isFixed = (eq: IMountedEquipmentInstance) =>
    hasFixedFrameSlots(eq.equipmentId);
  const fixed = unallocated.filter(isFixed);
  fillFixedPlaces(
    fixed,
    equipment,
    configuration,
    availableByLocation,
    assignments,
  );
  const placed = new Set(assignments.map(({ instanceId }) => instanceId));
  const unhittables = unallocated.filter((eq) => !isFixed(eq));
  const pairedIndex = fillPairedLocations(
    unhittables,
    0,
    availableByLocation,
    assignments,
  );
  const filledIndex = fillSingleLocations(
    unhittables,
    pairedIndex,
    availableByLocation,
    assignments,
  );
  const unassigned = [
    ...fixed.filter((eq) => !placed.has(eq.instanceId)),
    ...unhittables.slice(filledIndex),
  ].map((eq) => eq.instanceId);

  return { assignments, unassigned };
}
