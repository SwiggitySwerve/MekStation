/** Parts that open repair tickets still need after stores and open orders. */
import type { IShoppingList } from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type {
  IRepairPartRequirement,
  IRepairTicket,
} from '@/types/campaign/RepairTicket';

import { ratedActuator } from '@/lib/unit-cost/ratedActuator';
import { ratedEngine } from '@/lib/unit-cost/ratedEngine';
import { isSuitArmor } from '@/lib/unit-cost/smallUnitParts';
import { isTrooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';

import { partIdFor, stockIdOf } from '../partIdentity';
import {
  consumeRequiredParts,
  countParts,
  coverNeeds,
  hasRequiredParts,
  takeSpare,
} from '../partsInventory';
import { displayPartNames } from './partDisplayName';
import { inWorkOrder, isActiveRepairTicket } from './repairTicketLifecycle';

export interface IPartNeed {
  readonly partId: string;
  readonly partName: string;
  /** How many more to order. */
  readonly quantity: number;
  readonly isConsumable: boolean;
}

function partName(ticket: IRepairTicket, fallback: string): string {
  switch (ticket.kind) {
    case 'armor':
      return isSuitArmor(fallback)
        ? displayPartNames(fallback)
        : 'Armor Points';
    case 'structure':
      return isTrooperLocation(ticket.location ?? '')
        ? displayPartNames(fallback)
        : displayPartNames(`Internal Structure (${ticket.location ?? 'Any'})`);
    case 'ammo':
      return displayPartNames(`Ammo Rounds (${ticket.ammoBinId ?? 'Any'})`);
    case 'component':
      // A rated engine or actuator is ordered and stored under the name that
      // says which.
      return (ratedEngine(fallback) ?? ratedActuator(fallback))
        ? fallback
        : (ticket.componentName ?? fallback);
    case 'heat-recovery':
      return fallback;
  }
}

/**
 * What open tickets ask for once whole spares in `counts` have done their jobs.
 * Those spares are taken out, for the tickets in work order.
 */
export function needsBesideSpares(
  queue: readonly IRepairTicket[] | undefined,
  counts: Map<string, number>,
): readonly {
  readonly ticket: IRepairTicket;
  readonly part: IRepairPartRequirement;
}[] {
  const open = (queue ?? []).filter(isActiveRepairTicket);
  // Only one part of a ticket can have a spare.
  const filled = new Set(
    inWorkOrder(open).filter(({ partsRequired }) =>
      partsRequired.some((part) => takeSpare(counts, part)),
    ),
  );
  return open.flatMap((ticket) =>
    ticket.partsRequired
      .filter(
        (part) =>
          !part.matched &&
          part.quantity > 0 &&
          !(part.spare && filled.has(ticket)),
      )
      .map((part) => ({ ticket, part })),
  );
}

export function partsNeeded(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
  orders: IShoppingList | undefined,
  /** Spare parts to hold on top of the open repairs. */
  spares: readonly IPartNeed[] = [],
  /** The campaign's `compatibleAmmunition` option. */
  compatibleAmmo = false,
): readonly IPartNeed[] {
  const needs = new Map<string, IPartNeed>();
  const levels = new Map<string, number>();
  for (const spare of spares) {
    const known = needs.get(spare.partId)?.quantity ?? 0;
    needs.set(spare.partId, { ...spare, quantity: known + spare.quantity });
    levels.set(spare.partId, known + spare.quantity);
  }
  const covered = new Map(countParts(inventory));
  for (const order of orders?.items ?? []) {
    // A refit's part is spoken for.
    if (order.status === 'delivered' || order.refitOrderId) continue;
    const partId = stockIdOf(order);
    covered.set(partId, (covered.get(partId) ?? 0) + order.quantity);
  }
  for (const { ticket, part } of needsBesideSpares(queue, covered)) {
    const partId = partIdFor(part.partId);
    const known = needs.get(partId);
    needs.set(partId, {
      partId,
      partName: known?.partName ?? partName(ticket, part.partId),
      quantity: (known?.quantity ?? 0) + part.quantity,
      isConsumable: ticket.kind === 'ammo',
    });
  }
  const wanted = Array.from(needs.values());
  const short = coverNeeds(
    covered,
    wanted.map((need) => ({ ...need, spares: levels.get(need.partId) })),
    compatibleAmmo,
  );
  return wanted
    .map((need, index) => ({ ...need, quantity: short[index] ?? 0 }))
    .filter((need) => need.quantity > 0);
}

/**
 * Ids of the open tickets whose parts are all on hand. Each takes its parts in
 * work order, so one part is not promised twice. Stock itself is not changed.
 */
export function ticketsFilledFromStores(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
  compatibleAmmo = false,
): ReadonlySet<string> {
  let stock = inventory ?? [];
  const filled = new Set<string>();
  for (const ticket of inWorkOrder(
    (queue ?? []).filter(isActiveRepairTicket),
  )) {
    if (!hasRequiredParts(stock, ticket.partsRequired, compatibleAmmo))
      continue;
    stock = consumeRequiredParts(stock, ticket.partsRequired, compatibleAmmo);
    filled.add(ticket.ticketId);
  }
  return filled;
}
