import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { LOCATION_SLOT_COUNTS, type MechLocation } from '@/types/construction';
import {
  type MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import { EquipmentCategory } from '@/types/equipment';
import { isValidLocationForEquipment } from '@/types/equipment/EquipmentPlacement';
import {
  type ICriticalSlotIssue,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { itemAt } from '@/utils/indexed';

import type { ArmActuatorConfig } from './topology';

import { isSuperHeavy } from '../constructionRules/tonnage';
import { canShareSuperheavySlot } from '../superheavyAmmoPairs';
import { getSlotParts } from './parts';
import { getFixedSlotIndices } from './queries';
export { getSlotParts } from './parts';

/** TestMek.java:462-477 counts a split weapon's slots in both locations. */
export function hasAssignedCriticalSlots(
  item: IMountedEquipmentInstance,
): boolean {
  // MegaMek 48fcb2f64 TestMek.java:495-502 accepts LOC_NONE for zero slots.
  if (item.criticalSlots === 0) return true;
  if (!item.location) return false;
  const parts = getSlotParts(item);
  return (
    parts.reduce((total, part) => total + part.slots.length, 0) ===
      item.criticalSlots &&
    parts.every(
      ({ location, slots }) =>
        new Set(slots).size === slots.length &&
        slots.every(
          (index) =>
            Number.isInteger(index) &&
            index >= 0 &&
            index < (LOCATION_SLOT_COUNTS[location] ?? 0),
        ),
    )
  );
}

/**
 * How much of the mounted equipment's slot demand is actually placed in
 * critical slots. Items without a complete slot assignment (see
 * `hasAssignedCriticalSlots`) count as pending: they reserve capacity in the
 * slot budget but do not occupy a slot on the unit yet.
 */
export interface ISlotPlacementSummary {
  /** Slots held by equipment that has a complete slot assignment. */
  readonly placedSlots: number;
  /** Slots the unplaced equipment will need once placed. */
  readonly pendingSlots: number;
  /** Number of mounted items still waiting for a slot assignment. */
  readonly unplacedItems: number;
}

/** Slots the equipment needs, a shared superheavy ammunition slot once. */
export function countEquipmentSlots(
  equipment: readonly IMountedEquipmentInstance[],
): number {
  const placed = new Set<string>();
  let total = 0;
  for (const item of equipment) {
    if (item.category !== EquipmentCategory.AMMUNITION) {
      total += item.criticalSlots;
      continue;
    }
    const cells = getSlotParts(item).flatMap((part) =>
      part.slots.map((slot) => `${part.location}:${slot}`),
    );
    const shared = cells.filter((cell) => placed.has(cell)).length;
    cells.forEach((cell) => placed.add(cell));
    total += item.criticalSlots - shared;
  }
  return total;
}

export function getSlotPlacementSummary(
  equipment: readonly IMountedEquipmentInstance[],
): ISlotPlacementSummary {
  let placedSlots = 0;
  let pendingSlots = 0;
  let unplacedItems = 0;
  for (const item of equipment) {
    if (hasAssignedCriticalSlots(item)) {
      placedSlots += item.criticalSlots;
    } else {
      pendingSlots += item.criticalSlots;
      unplacedItems += 1;
    }
  }
  return { placedSlots, pendingSlots, unplacedItems };
}

export function getEquipmentSlotIssues(
  equipment: readonly IMountedEquipmentInstance[],
  configuration: MechConfiguration,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  tonnage?: number,
): ICriticalSlotIssue[] {
  const issues: ICriticalSlotIssue[] = [];
  const locations = getLocationsForConfig(configuration);
  const occupants = new Map<string, IMountedEquipmentInstance>();
  const paired = new Set<string>();
  const superheavy = tonnage !== undefined && isSuperHeavy(tonnage);
  const add = (item: IMountedEquipmentInstance, message: string): void => {
    if (
      !issues.some(
        (issue) =>
          issue.instanceId === item.instanceId && issue.message === message,
      )
    )
      issues.push({
        instanceId: item.instanceId,
        location: item.location,
        message,
        severity: UnitValidationSeverity.ERROR,
      });
  };
  for (const item of equipment) {
    if (!item.location) {
      if (!hasAssignedCriticalSlots(item))
        add(item, `${item.name} needs a location.`);
      continue;
    }
    const location = item.location as MechLocation;
    if (!locations.includes(location)) {
      add(
        item,
        `${item.name} is assigned to ${location}, which is not part of this configuration.`,
      );
      continue;
    }
    if (!isValidLocationForEquipment(item.equipmentId, location))
      add(item, `${item.name} cannot be placed in ${location}.`);
    if (!hasAssignedCriticalSlots(item))
      add(
        item,
        `${item.name} in ${location} needs ${item.criticalSlots} distinct critical slots.`,
      );
    for (const { location: partLocation, slots } of getSlotParts(item)) {
      const fixed = getFixedSlotIndices(
        partLocation,
        engineType,
        engineRating,
        gyroType,
        armActuators,
        cockpitType,
        configuration,
      );
      for (const index of slots) {
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= LOCATION_SLOT_COUNTS[partLocation]
        )
          add(item, `${item.name} has an invalid slot in ${partLocation}.`);
        if (fixed.has(index))
          add(
            item,
            `${item.name} overlaps a fixed system in ${partLocation}, slot ${index + 1}.`,
          );
        const key = `${partLocation}:${index}`;
        const other = occupants.get(key);
        if (
          other &&
          superheavy &&
          !paired.has(key) &&
          canShareSuperheavySlot(other, item)
        )
          paired.add(key);
        else if (other && other.instanceId !== item.instanceId) {
          const message = `${item.name} and ${other.name} overlap in ${partLocation}, slot ${index + 1}.`;
          add(item, message);
          add(other, message);
        } else occupants.set(key, item);
      }
      const sorted = [...slots].sort((a, b) => a - b);
      if (
        sorted.some((index, i) => i > 0 && index !== itemAt(sorted, i - 1) + 1)
      )
        add(item, `${item.name} needs contiguous slots in ${partLocation}.`);
    }
  }
  return issues;
}
