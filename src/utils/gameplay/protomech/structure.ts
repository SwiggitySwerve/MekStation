/**
 * ProtoMech damage-state support
 *
 * Decides whether a ProtoMech combat state carries every value the hit owner
 * (`gameSessionProtoMechAttackResolution.ts`) reads, without inventing any.
 * Locations follow pinned MegaMek (`goalPins.megamek`
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587):
 *
 * - One Legs location for every chassis, quads included (`ProtoMek.java:107`,
 *   `LOC_LEG`); MekStation's Front/Rear Legs keys have no MegaMek location.
 * - A quad has no arms and a ProtoMech without a main gun has no main gun
 *   (`ProtoMek.java:786-788`, `IArmorState.ARMOR_NA`).
 * - The damage locations are exactly those the hit table can reach
 *   (`hitLocation.ts`, `ProtoMek.java:661-737`).
 *
 * Callers check this before a ProtoMech is fired at, so an unsupported state
 * is refused up front instead of failing partway through a volley. It is a
 * pure read and plays no part in replay folds.
 */

import type {
  ProtoChassis,
  ProtoLocation,
} from '@/types/unit/ProtoMechInterfaces';

import type { IProtoMechCombatState } from './state';

import { PROTO_HIT_TABLE, mapSlotToLocation } from './hitLocation';

/**
 * Locations a ProtoMech of this shape can take damage in, in hit-table order.
 * Damage only enters through the hit table and transfers to the Torso, which
 * the table always reaches.
 */
export function protoMechDamageLocations(
  chassisType: ProtoChassis,
  hasMainGun: boolean,
): readonly ProtoLocation[] {
  const locations: ProtoLocation[] = [];
  for (const slot of Object.values(PROTO_HIT_TABLE)) {
    const location = mapSlotToLocation(slot, chassisType, hasMainGun);
    if (location !== null && !locations.includes(location)) {
      locations.push(location);
    }
  }
  return locations;
}

function isNonNegativeInteger(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 0;
}

/**
 * True when `state` has coherent values for every damage location and none
 * for locations the ProtoMech does not have:
 *
 * - armor is a non-negative integer for each damage location;
 * - structure is a positive integer, or 0 on a location already listed in
 *   `destroyedLocations`;
 * - no armor, structure or destroyed entry names another location, which
 *   rejects split quad Front/Rear Legs data, arms on a quad and a main gun
 *   that is not fitted.
 */
export function isSupportedProtoMechDamageState(
  state: IProtoMechCombatState,
): boolean {
  const locations = protoMechDamageLocations(
    state.chassisType,
    state.hasMainGun,
  );
  const destroyed = new Set<ProtoLocation>(state.destroyedLocations);

  for (const location of locations) {
    if (!isNonNegativeInteger(state.armorByLocation[location])) return false;
    const structure = state.structureByLocation[location];
    if (!isNonNegativeInteger(structure)) return false;
    if (structure === 0 && !destroyed.has(location)) return false;
  }

  const known = new Set<string>(locations);
  const keyed = [
    ...Object.keys(state.armorByLocation),
    ...Object.keys(state.structureByLocation),
    ...destroyed,
  ];
  return keyed.every((location) => known.has(location));
}
