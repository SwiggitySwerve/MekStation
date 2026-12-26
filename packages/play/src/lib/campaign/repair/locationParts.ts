/** Which part the armor, structure or system of a unit is repaired with. */
import type {
  IDestroyedComponent,
  IUnitMaxState,
  IUnitNewPrice,
} from '@/types/campaign/UnitCombatState';

import { ratedActuatorName } from '@/lib/unit-cost/ratedActuator';
import {
  REPLACEMENT_TROOPER,
  SUIT_ARMOR,
} from '@/lib/unit-cost/smallUnitParts';
import { isArmorPoints } from '@/lib/unit-cost/spareSystem';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import { sparesOf } from '../maxState/knownSpares';
import { partIdFor } from '../partIdentity';

/** The part of one armor point. */
export const armorPartOf = (location: string): string =>
  trooperIndexOf(location) === undefined ? 'standard-armor-pt' : SUIT_ARMOR;

/**
 * The part of one structure point. A platoon's points are its soldiers and a
 * squad's trooper has one, his suit, so those are bought whole.
 */
export function structurePartOf(
  location: string,
  newPrice?: Pick<IUnitNewPrice, 'suitPart'>,
): string {
  if (location === PLATOON_LOCATION) return REPLACEMENT_TROOPER;
  return trooperIndexOf(location) === undefined
    ? `internal-structure-${location.toLowerCase()}`
    : (newPrice?.suitPart ?? 'battle-suit');
}

/**
 * The part a broken or stocked component is replaced with. A 'Mech asks for its
 * own engine and for actuators of its weight when it knows them.
 */
export function componentPartOf(
  { componentType, name }: Pick<IDestroyedComponent, 'componentType' | 'name'>,
  newPrice: IUnitNewPrice | undefined,
): string {
  if (componentType === 'engine' || name === 'Engine')
    return newPrice?.enginePart ?? name;
  return ratedActuatorName(name, newPrice?.upkeep?.tons) ?? name;
}

/**
 * The stored part that replaces a gyro, a cockpit or the frame of a location
 * whole, or the points of an armor other than standard
 * (`IRepairPartRequirement.spare`); empty for any other part and for a unit
 * whose names are not known.
 */
export function spareFor(
  system: string,
  limits: IUnitMaxState,
  location = '',
): { readonly spare?: string } {
  if (
    system !== 'gyro' &&
    system !== 'cockpit' &&
    system !== 'frame' &&
    system !== 'armor'
  )
    return {};
  const name = sparesOf(limits)?.[system];
  if (system === 'armor')
    return name && isArmorPoints(partIdFor(name))
      ? { spare: partIdFor(name) }
      : {};
  return name ? { spare: partIdFor(`${location} ${name}`) } : {};
}
