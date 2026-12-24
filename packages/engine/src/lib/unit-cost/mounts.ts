/**
 * What a unit file mounts, and what the mounts cost: the part of MegaMek's
 * common/cost/CostCalculator.java:117-191 (48fcb2f64) that every unit kind but
 * the 'Mech shares. A 'Mech reads its critical slots instead
 * (`mechEquipmentCost.ts`).
 */
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';

import type { IMechCostUnit } from './mechCostSlots';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  AMMUNITION,
  ammunitionCost,
  catalogItem,
  EXPLOSIVE_ITEM,
  oneShotAmmoPrice,
} from './mechEquipmentCost';

/** The mounts of a canonical unit file. */
export interface IMountingUnit extends Pick<IMechCostUnit, 'techBase'> {
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
  }[];
}

/** One mounted weapon, item or ammunition bin of the file. */
export function mountsOf(unit: IMountingUnit) {
  return (unit.equipment ?? []).map(({ name, location }) => {
    const token = name.replace(/(?::OMNI|\(ST\))+$/i, '').trim();
    const key = token.toLowerCase().replace(/[^a-z0-9]/g, '');
    const entry = AMMUNITION.test(key) ? undefined : catalogItem(token, unit);
    return {
      token,
      key,
      location,
      entry,
      weapon: !!entry && isFireWeaponCategory(entry.category),
    };
  });
}

export type IUnitMount = ReturnType<typeof mountsOf>[number];

/** A weight every one of these weapons must have; an unknown one is named. */
export function tonsOf(
  weapons: readonly IUnitMount[],
  unpriced: Set<string>,
): number {
  return weapons.reduce((sum, { entry, token }) => {
    if (entry?.weight === undefined) unpriced.add(`weight of ${token}`);
    return sum + (entry?.weight ?? 0);
  }, 0);
}

/**
 * Every mount, its ammunition included. `variablePrice` gives what an item
 * priced from the unit costs, and undefined for any other item. A location with
 * something explosive in it is added to `explosive`.
 */
export function mountsCost(
  mounts: readonly IUnitMount[],
  variablePrice: (mount: IUnitMount) => number | undefined,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
  explosive = new Set<string>(),
): number {
  for (const { key, location } of mounts)
    if (EXPLOSIVE_ITEM.test(key)) explosive.add(location);
  let cost = 0;
  for (const mount of mounts) {
    if (AMMUNITION.test(mount.key)) continue;
    const variable = variablePrice(mount);
    const price =
      variable ?? (mount.entry && priceOf(mount.entry.id, 'equipment'));
    const shot = oneShotAmmoPrice(mount, priceOf);
    if (price === undefined || (price === 0 && variable === undefined))
      unpriced.add(mount.token);
    else cost += price;
    if (shot === undefined) unpriced.add(`${mount.token} one-shot ammunition`);
    else if (shot !== 'not one-shot') cost += shot;
  }
  return (
    cost +
    ammunitionCost(
      mounts.filter(({ key }) => AMMUNITION.test(key)),
      priceOf,
      unpriced,
      explosive,
    )
  );
}

/** Rounded up to the cent, without binary noise below a hundredth of one. */
export const wholeCents = (cBills: number): number =>
  Math.ceil(Math.round(cBills * 10_000) / 100) / 100;
