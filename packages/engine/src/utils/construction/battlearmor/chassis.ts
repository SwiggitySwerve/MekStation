/**
 * Battle Armor Chassis Utilities
 *
 * Rules for Biped vs Quad chassis: manipulator count, slot capacity,
 * and arm-mount eligibility.
 *
 * Requirement: Manipulator Configuration
 */

import {
  BAChassisType,
  BALocation,
  BA_BIPED_SLOT_CAPACITY,
  BA_QUAD_SLOT_CAPACITY,
} from '@/types/unit/BattleArmorInterfaces';

/**
 * Return the slot capacity table for the given chassis type.
 * Quad has 0 arm slots; both share Body (2) and Leg (1) slots.
 */
export function getSlotCapacity(
  chassisType: BAChassisType,
): Readonly<Record<BALocation, number>> {
  return chassisType === BAChassisType.BIPED
    ? BA_BIPED_SLOT_CAPACITY
    : BA_QUAD_SLOT_CAPACITY;
}

/**
 * Check whether a given location is an arm location.
 */
export function isArmLocation(location: BALocation): boolean {
  return location === BALocation.LEFT_ARM || location === BALocation.RIGHT_ARM;
}

/**
 * Check whether a given location is a leg location.
 * Leg-mounted equipment is restricted to anti-personnel weapons only.
 */
export function isLegLocation(location: BALocation): boolean {
  return location === BALocation.LEFT_LEG || location === BALocation.RIGHT_LEG;
}
