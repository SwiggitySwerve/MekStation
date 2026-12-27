/**
 * Equipment Placement Rules
 *
 * Defines location restrictions and split allocation for equipment.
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
 * The equipment ids that only some locations may hold.
 *
 * Mek location rules follow MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * `TestMek.isValidMekLocation` (TestMek.java:1658-1810). It has no location
 * rule for ECM suites, so Guardian ECM has no entry here.
 */
const LOCATION_RESTRICTIONS: ReadonlyMap<string, LocationRestriction> = new Map(
  [
    // C3 Master can't be in head
    ['c3-master', LocationRestriction.NOT_HEAD],
    // Beagle must be in torso
    ['beagle-probe', LocationRestriction.TORSO_ONLY],
    // IS CASE and CASE-P: any torso location, centre torso included
    // (TestMek.java:1752-1760, IS_CASE / IS_CASE_P, `mek.locationIsTorso`).
    // CASE II (IS and Clan) and Clan CASE are deliberately unrestricted, as in Java.
    ['case', LocationRestriction.TORSO_ONLY],
    ['case-p-prototype', LocationRestriction.TORSO_ONLY],
    // Jump Jets - can only go in torsos and legs
    ['jump-jet-light', LocationRestriction.TORSO_OR_LEG],
    ['jump-jet-medium', LocationRestriction.TORSO_OR_LEG],
    ['jump-jet-heavy', LocationRestriction.TORSO_OR_LEG],
    ['improved-jump-jet-light', LocationRestriction.TORSO_OR_LEG],
    ['improved-jump-jet-medium', LocationRestriction.TORSO_OR_LEG],
    ['improved-jump-jet-heavy', LocationRestriction.TORSO_OR_LEG],
    ['prototype-improved-jump-jet', LocationRestriction.TORSO_OR_LEG],
  ],
);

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
 * Check if location is valid for equipment
 */
export function isValidLocationForEquipment(
  equipmentId: string,
  location: MechLocation,
): boolean {
  return LOCATION_RESTRICTION_CHECKS[
    LOCATION_RESTRICTIONS.get(equipmentId) ?? LocationRestriction.NONE
  ](location);
}

const SPLIT_EQUIPMENT_IDS = new Set([
  'endo-steel-is',
  'endo-steel-clan',
  'ferro-fibrous-is',
  'ferro-fibrous-clan',
]);

/** Whether the equipment is allocated slot by slot across locations. */
export function isSplitEquipment(equipmentId: string): boolean {
  return SPLIT_EQUIPMENT_IDS.has(equipmentId);
}
