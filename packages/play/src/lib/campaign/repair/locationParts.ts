/** Which part the armor or structure of one location is repaired with. */
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';

import {
  REPLACEMENT_TROOPER,
  SUIT_ARMOR,
} from '@/lib/unit-cost/smallUnitParts';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';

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
