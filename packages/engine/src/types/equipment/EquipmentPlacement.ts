/**
 * Equipment Placement Rules
 *
 * Defines location restrictions and placement rules for equipment.
 */

import { MechLocation } from '../construction/CriticalSlotAllocation';

/**
 * Location restriction types
 */
export enum LocationRestriction {
  NONE = 'None', // Can be placed anywhere
  TORSO_ONLY = 'Torso Only', // CT, LT, RT only
  NOT_HEAD = 'Not Head', // Anywhere except head
  TORSO_OR_LEG = 'Torso or Leg', // CT, LT, RT, LL, RL (for jump jets)
}

/**
 * Equipment placement rule
 */
export interface EquipmentPlacementRule {
  readonly equipmentId: string;
  readonly restriction: LocationRestriction;
  readonly mustBeContiguous: boolean;
  readonly canSplit: boolean;
  readonly maxPerLocation: number;
  readonly requiredLocations?: MechLocation[];
  readonly forbiddenLocations?: MechLocation[];
}

/**
 * Standard placement rules
 *
 * Mek location rules follow MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * `TestMek.isValidMekLocation` (TestMek.java:1658-1810). It has no location
 * rule for ECM suites, so Guardian ECM has no entry here.
 */
export const PLACEMENT_RULES: readonly EquipmentPlacementRule[] = [
  // C3 Master can't be in head
  {
    equipmentId: 'c3-master',
    restriction: LocationRestriction.NOT_HEAD,
    mustBeContiguous: true,
    canSplit: false,
    maxPerLocation: 1,
  },
  // Beagle must be in torso
  {
    equipmentId: 'beagle-probe',
    restriction: LocationRestriction.TORSO_ONLY,
    mustBeContiguous: true,
    canSplit: false,
    maxPerLocation: 1,
  },
  // IS CASE and CASE-P: any torso location, centre torso included
  // (TestMek.java:1752-1760, IS_CASE / IS_CASE_P, `mek.locationIsTorso`).
  // CASE II (IS and Clan) and Clan CASE are deliberately unrestricted, as in Java.
  {
    equipmentId: 'case',
    restriction: LocationRestriction.TORSO_ONLY,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 1,
  },
  {
    equipmentId: 'case-p-prototype',
    restriction: LocationRestriction.TORSO_ONLY,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 1,
  },
  // Jump Jets - can only go in torsos and legs
  {
    equipmentId: 'jump-jet-light',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 6,
  },
  {
    equipmentId: 'jump-jet-medium',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 6,
  },
  {
    equipmentId: 'jump-jet-heavy',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 6,
  },
  {
    equipmentId: 'improved-jump-jet-light',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 3, // 2 slots each
  },
  {
    equipmentId: 'improved-jump-jet-medium',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 3,
  },
  {
    equipmentId: 'improved-jump-jet-heavy',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 3,
  },
  {
    equipmentId: 'prototype-improved-jump-jet',
    restriction: LocationRestriction.TORSO_OR_LEG,
    mustBeContiguous: false,
    canSplit: false,
    maxPerLocation: 6,
  },
] as const;

const TORSO_LOCATION_VALUES = [
  MechLocation.CENTER_TORSO,
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
] as const;
const LEG_LOCATION_VALUES = [
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
] as const;

const TORSO_LOCATIONS = new Set<MechLocation>(TORSO_LOCATION_VALUES);
const TORSO_OR_LEG_LOCATIONS = new Set<MechLocation>([
  ...TORSO_LOCATION_VALUES,
  ...LEG_LOCATION_VALUES,
]);

type LocationRestrictionCheck = (location: MechLocation) => boolean;

const LOCATION_RESTRICTION_CHECKS: Readonly<
  Record<LocationRestriction, LocationRestrictionCheck>
> = {
  [LocationRestriction.NONE]: () => true,
  [LocationRestriction.TORSO_ONLY]: (location) => TORSO_LOCATIONS.has(location),
  [LocationRestriction.NOT_HEAD]: (location) => location !== MechLocation.HEAD,
  [LocationRestriction.TORSO_OR_LEG]: (location) =>
    TORSO_OR_LEG_LOCATIONS.has(location),
};

/**
 * Get placement rule for equipment
 */
export function getPlacementRule(
  equipmentId: string,
): EquipmentPlacementRule | undefined {
  return PLACEMENT_RULES.find((r) => r.equipmentId === equipmentId);
}

/**
 * Check if location is valid for equipment
 */
export function isValidLocationForEquipment(
  equipmentId: string,
  location: MechLocation,
): boolean {
  const rule = getPlacementRule(equipmentId);

  // Check forbiddenLocations first
  if (rule?.forbiddenLocations?.includes(location)) {
    return false;
  }

  return LOCATION_RESTRICTION_CHECKS[
    rule?.restriction ?? LocationRestriction.NONE
  ](location);
}

/**
 * Split equipment rules
 * Some equipment can be split across locations (like XL engine)
 */
export interface SplitEquipmentRule {
  readonly equipmentId: string;
  readonly totalSlots: number;
  readonly canSplitAcross: MechLocation[];
  readonly minimumSlotsPerLocation: number;
  readonly maximumLocations: number;
}

/**
 * Standard split equipment rules
 */
const SPLIT_EQUIPMENT_RULES: readonly SplitEquipmentRule[] = [
  // Endo Steel (IS) - 14 slots, can go anywhere
  {
    equipmentId: 'endo-steel-is',
    totalSlots: 14,
    canSplitAcross: Object.values(MechLocation) as MechLocation[],
    minimumSlotsPerLocation: 1,
    maximumLocations: 8,
  },
  // Endo Steel (Clan) - 7 slots
  {
    equipmentId: 'endo-steel-clan',
    totalSlots: 7,
    canSplitAcross: Object.values(MechLocation) as MechLocation[],
    minimumSlotsPerLocation: 1,
    maximumLocations: 7,
  },
  // Ferro-Fibrous (IS) - 14 slots
  {
    equipmentId: 'ferro-fibrous-is',
    totalSlots: 14,
    canSplitAcross: Object.values(MechLocation) as MechLocation[],
    minimumSlotsPerLocation: 1,
    maximumLocations: 8,
  },
  // Ferro-Fibrous (Clan) - 7 slots
  {
    equipmentId: 'ferro-fibrous-clan',
    totalSlots: 7,
    canSplitAcross: Object.values(MechLocation) as MechLocation[],
    minimumSlotsPerLocation: 1,
    maximumLocations: 7,
  },
] as const;

/**
 * Get split equipment rule
 */
export function getSplitEquipmentRule(
  equipmentId: string,
): SplitEquipmentRule | undefined {
  return SPLIT_EQUIPMENT_RULES.find((r) => r.equipmentId === equipmentId);
}
