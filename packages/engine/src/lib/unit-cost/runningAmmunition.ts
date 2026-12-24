/**
 * The price of one full load of a unit's ammunition, which MekHQ's monthly
 * training ammunition is a quarter of (e7adc2c6f unit/Unit.java:9127-9137,
 * "Unit"). Bins are read and priced as `mechEquipmentCost.ts` reads them.
 */
import {
  getAmmunitionEntry,
  getAmmunitionWeightEntry,
} from '@/utils/construction/equipmentBV/resolution';

import type { EquipmentPriceLookup } from './priceLookup';

import { mechCostSlots, type IMechCostUnit } from './mechCostSlots';
import {
  AMMUNITION,
  ammunitionCost,
  catalogItem,
  oneShotAmmoPrice,
} from './mechEquipmentCost';
import { mountsOf, type IMountingUnit } from './mounts';

/** The lists of a unit file that its ammunition is read from. */
interface IAmmunitionDesign {
  readonly fieldGuns?: readonly { readonly name: string }[];
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
  }[];
}

/** Shots in a ton of this ammunition, when the catalog says. */
const shotsPerTon = (token: string): number | undefined =>
  (getAmmunitionWeightEntry(token) ?? getAmmunitionEntry(token))?.shotsPerTon;

/**
 * The price of one bin's full load: a ton's price, or its share for a bin that
 * states its shots. A bin the catalog cannot price adds nothing.
 */
function binPrice(
  token: string,
  location: string,
  shots: number | undefined,
  priceOf: EquipmentPriceLookup,
): number {
  const key = token.toLowerCase().replace(/[^a-z0-9]/g, '');
  const price = ammunitionCost(
    [{ key, token, location }],
    priceOf,
    new Set<string>(),
    new Set<string>(),
  );
  const perTon = shots === undefined ? undefined : shotsPerTon(token);
  return perTon ? (price * shots!) / perTon : price;
}

/**
 * The one round inside a one-shot launcher (Unit.java:4775-4790). A rocket
 * launcher's price is already that of its one shot.
 */
function oneShotPrice(token: string, priceOf: EquipmentPriceLookup): number {
  const price = oneShotAmmoPrice({ token }, priceOf);
  if (price === 'not one-shot' || price === undefined) return 0;
  const perTon = /srm|srt/i.test(token)
    ? shotsPerTon('ammo-srm-2')
    : /lrm|lrt/i.test(token)
      ? shotsPerTon('ammo-lrm-5')
      : /narc/i.test(token)
        ? shotsPerTon('narc-ammo')
        : 1;
  return price / (perTon ?? 1);
}

/** Full loads of a 'Mech: one bin a critical slot, one round a one-shot mount. */
function mechLoads(unit: IMechCostUnit, priceOf: EquipmentPriceLookup): number {
  let total = 0;
  for (const { token, key, location } of mechCostSlots(unit)) {
    if (AMMUNITION.test(key)) {
      total += binPrice(token, location, undefined, priceOf);
      continue;
    }
    const shot = oneShotPrice(token, priceOf);
    if (shot) total += shot / (catalogItem(token, unit)?.criticalSlots || 1);
  }
  return total;
}

/**
 * Full loads of a unit that lists its mounts. A large craft bin is written
 * "name:shots" and a ProtoMech bin "name (shots)", with "(B)"/"(R)" marks
 * before the name (common/loaders/BLKFile.java:1005-1019).
 */
function listedLoads(
  unit: IMountingUnit,
  lines: readonly { readonly name: string; readonly location: string }[],
  priceOf: EquipmentPriceLookup,
): number {
  const shots: (number | undefined)[] = [];
  const equipment = lines.map(({ name, location }) => {
    const bare = name.replace(/^(?:\([A-Z]\)\s*)*/, '');
    const stated = /(?<!:SIZE):(\d+)$|\s\((\d+)\)$/i.exec(bare);
    shots.push(stated ? Number(stated[1] ?? stated[2]) : undefined);
    return {
      name: stated ? bare.slice(0, stated.index) : bare,
      location,
    };
  });
  return mountsOf({ techBase: unit.techBase, equipment }).reduce(
    (total, { token, key, location }, index) =>
      total +
      (AMMUNITION.test(key)
        ? binPrice(token, location, shots[index], priceOf)
        : oneShotPrice(token, priceOf)),
    0,
  );
}

/** The price of a full load of a unit's ammunition, by kind of unit. */
export function fullAmmunitionLoadPrice(
  design: object,
  kind: string,
  priceOf: EquipmentPriceLookup,
): number {
  const unit = design as IAmmunitionDesign;
  const mounting = design as IMountingUnit;
  if (kind === 'mech') return mechLoads(design as IMechCostUnit, priceOf);
  // MegaMek's ordinary battle armor rounds cost nothing.
  if (kind === 'battleArmor') return 0;
  if (kind === 'infantry')
    // Field guns' bins; a platoon's own weapons have none.
    return listedLoads(
      mounting,
      (unit.fieldGuns ?? []).map(({ name }) => ({
        name,
        location: 'FIELD_GUNS',
      })),
      priceOf,
    );
  return listedLoads(mounting, unit.equipment ?? [], priceOf);
}
