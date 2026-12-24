/**
 * What a fighter's mounts cost, with its bays added
 * (common/cost/CostCalculator.java:117-217 at MegaMek 48fcb2f64).
 */
import { isNonExplosiveAmmo } from '@/utils/construction/battleValueExplosivePenalties';

import type { EquipmentPriceLookup } from './priceLookup';

import { AMMUNITION } from './mechEquipmentCost';
import {
  explosivesOf,
  mountsCost,
  mountsOf,
  unitPricedItem,
  type IMountingUnit,
  type IUnitMount,
} from './mounts';
import { vehicleBayCost } from './vehicleBays';

/** The parts of a unit file that its equipment price is made from. */
export interface IAeroEquipmentUnit extends IMountingUnit {
  readonly tonnage: number;
  readonly transporters?: readonly string[];
}

/** Chassis changes are paid for in the chassis price, not as items. */
const CHASSIS_MOD = /chassis(mod)?$|^environmentalsealing$|^armoredchassis/;

/** Armor listed as an item; the armor price pays for it (CostCalculator.java:146). */
const ARMOR_ITEM =
  /^(is|cl|clan)?(vehicular)?(stealth|reflective|reactive|ferroaluminum|ferrolamellor|heavyferroaluminum|lightferroaluminum)(armor)?$/;

/** Items other prices already pay for. */
const isFree = (key: string): boolean =>
  CHASSIS_MOD.test(key) || ARMOR_ITEM.test(key) || /flotationhull$/.test(key);

/** The mounts of a file whose names may end in ":SIZE:n", with that size. */
export function aeroMounts(unit: IAeroEquipmentUnit): {
  readonly mounts: readonly IUnitMount[];
  readonly sizes: readonly number[];
} {
  const sizes = (unit.equipment ?? []).map(({ name }) =>
    Number(/:SIZE:([\d.]+)/i.exec(name)?.[1] ?? 0),
  );
  const mounts = mountsOf({
    ...unit,
    equipment: unit.equipment?.map(({ name, location }) => ({
      name: name.replace(/:SIZE:[\d.]+/i, ''),
      location,
    })),
  });
  return { mounts, sizes };
}

/**
 * The places a Clan fighter's explosives need CASE: one for each arc with an
 * explosive weapon and one more for everything else explosive, ammunition and
 * the shot of a one-shot launcher included (Aero.java:1811-1839).
 */
function caseLocations(mounts: readonly IUnitMount[]): number {
  const places = new Set<string>();
  for (const mount of mounts) {
    const { key, token, location, weapon } = mount;
    if (AMMUNITION.test(key) && !isNonExplosiveAmmo(token))
      places.add('elsewhere');
    const { item, shot } = explosivesOf(mount);
    if (item) places.add(weapon ? location : 'elsewhere');
    if (shot) places.add('elsewhere');
  }
  return places.size;
}

/**
 * Weapons, equipment, ammunition, bays and, for a Clan fighter, the CASE it
 * carries without mounting it.
 */
export function aeroEquipmentCost(
  unit: IAeroEquipmentUnit,
  clan: boolean,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const { mounts, sizes } = aeroMounts(unit);
  const items = mountsCost(
    mounts,
    (mount) =>
      isFree(mount.key)
        ? 0
        : unitPricedItem(mount.key, {
            tonnage: unit.tonnage,
            size: sizes[mounts.indexOf(mount)] ?? 0,
            mounts,
            priceOf,
            unpriced,
          }),
    priceOf,
    unpriced,
  );
  const cases = mounts.filter(({ key }) => /^(is|cl)case$/.test(key)).length;
  return (
    items +
    (clan ? 50_000 * Math.max(0, caseLocations(mounts) - cases) : 0) +
    vehicleBayCost(unit.transporters ?? [], clan, unpriced)
  );
}
