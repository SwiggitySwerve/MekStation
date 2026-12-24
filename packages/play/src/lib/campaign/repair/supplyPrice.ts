/**
 * What a campaign pays for repair supplies and refits. The one owner of these
 * prices: the Solo workshop, part orders, restocking, part sales, employer
 * support, salvage values and refit orders all ask here.
 *
 * A component costs its equipment catalog price, and a round its share of its
 * bin's price. Armor, structure and whatever the catalog cannot price
 * (engine, gyro, actuators, items priced by the unit) take the flat rates.
 * Prices come from the catalog files built into the app, so the browser and the
 * server agree. Labor is free and parts already in stores cost nothing.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { RepairTicketKind } from '@/types/campaign/RepairTicket';

import {
  equipmentPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '@/lib/unit-cost/priceLookup';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBV/catalogData';

import { partIdFor } from '../partIdentity';

/** C-bills per point, round or component where the catalog has no price. */
export const SUPPLY_RATES = {
  armor: 625,
  structure: 1250,
  ammo: 100,
  component: 10_000,
} as const satisfies Record<Exclude<RepairTicketKind, 'heat-recovery'>, number>;

/** A later file wins, so weapons come last, as in the loaded catalog. */
const CATALOG_ITEMS = [
  ...ELECTRONICS_CATALOG_FILES,
  ...MISCELLANEOUS_CATALOG_FILES,
  ...AMMUNITION_CATALOG_FILES,
  ...WEAPON_CATALOG_FILES,
].flatMap(
  (file) => (file.items ?? []) as unknown as (IPricedEquipment & IBin)[],
);

interface IBin {
  readonly shotsPerTon?: number;
}

const catalogPrice = createEquipmentPriceLookup(CATALOG_ITEMS);

const SHOTS_PER_BIN = new Map(
  CATALOG_ITEMS.flatMap(({ id, shotsPerTon }) =>
    shotsPerTon ? [[id, shotsPerTon] as const] : [],
  ),
);

/** A repair's ammunition part: `ammo-<location>-<index>-<catalog ammo id>`. */
const BIN_PART = /^ammo-[a-z-]+?-\d+-(.+)$/;

export type SupplyKind = keyof typeof SUPPLY_RATES;

/**
 * Which rate an ordered part takes, by the ids repair tickets give their
 * supplies (`repairQueueBuilder.ts`). Anything else is a component.
 */
export function supplyKindOf(part: string): SupplyKind {
  const partId = partIdFor(part);
  if (partId === partIdFor('standard-armor-pt')) return 'armor';
  if (partId.startsWith('internal-structure-')) return 'structure';
  return /(?:^|-)ammo(?:-|$)/.test(partId) ? 'ammo' : 'component';
}

/**
 * C-bills for one of a part before the campaign's price settings. A catalog
 * price of 0 is no price.
 */
export function listPrice(kind: SupplyKind, part: string): number {
  if (kind === 'component')
    return catalogPrice(partIdFor(part), 'equipment') || SUPPLY_RATES[kind];
  if (kind !== 'ammo') return SUPPLY_RATES[kind];
  const bin = BIN_PART.exec(partIdFor(part))?.[1] ?? '';
  const price = catalogPrice(bin, 'ammunition');
  const shots = SHOTS_PER_BIN.get(bin);
  return price && shots ? price / shots : SUPPLY_RATES[kind];
}

/**
 * Whole C-bills for `quantity` of one part. `design` is the unit the part is
 * for; an order for stores has none, so only the part's own technology counts.
 */
export function supplyPrice(
  options: ICampaignOptions,
  kind: SupplyKind,
  partId: string,
  quantity: number,
  design: IDesignTechnology = {},
): number {
  const pays =
    kind === 'ammo' ? options.payForAmmunition : options.payForRepairs;
  return pays
    ? Math.round(
        quantity *
          listPrice(kind, partId) *
          options.acquisitionCostMultiplier *
          equipmentPriceMultiplier(options, partId, design),
      )
    : 0;
}

/** What the campaign pays for `quantity` of a part ordered for stores. */
export function orderedPartPrice(
  options: ICampaignOptions,
  part: string,
  quantity: number,
): number {
  const partId = partIdFor(part);
  return supplyPrice(options, supplyKindOf(partId), partId, quantity);
}

/** Whole C-bills for a refit, from the fixed estimate of its order. */
export function refitPrice(
  options: ICampaignOptions,
  estimatedCost: number,
): number {
  return options.payForRepairs
    ? Math.round(estimatedCost * options.repairCostMultiplier)
    : 0;
}
