/**
 * What a campaign pays for repair supplies and refits. The one owner of these
 * prices: the Solo workshop, part orders and refit orders all ask here.
 *
 * Repair tickets name abstract parts (`standard-armor-pt`, `ammo-<bin>`) with
 * no market price owner, so these are provisional flat rates instead of
 * upstream parity. Labor is free and parts already in stores cost nothing.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { RepairTicketKind } from '@/types/campaign/RepairTicket';

import {
  equipmentPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';

import { partIdFor } from '../partIdentity';

/** C-bills per point, round or component. */
export const SUPPLY_RATES = {
  armor: 625,
  structure: 1250,
  ammo: 100,
  component: 10_000,
} as const satisfies Record<Exclude<RepairTicketKind, 'heat-recovery'>, number>;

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
          SUPPLY_RATES[kind] *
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
