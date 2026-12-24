/** Parts that open repair tickets still need after stores and open orders. */
import type { IShoppingList } from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { ratedEngine } from '@/lib/unit-cost/ratedEngine';

import { partIdFor } from '../partIdentity';
import {
  consumeRequiredParts,
  countParts,
  exactNeedsFirst,
  hasRequiredParts,
  takeFromCounts,
} from '../partsInventory';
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
      return 'Armor Points';
    case 'structure':
      return `Internal Structure (${ticket.location ?? 'Any'})`;
    case 'ammo':
      return `Ammo Rounds (${ticket.ammoBinId ?? 'Any'})`;
    case 'component':
      // A rated engine is ordered and stored under the name that says which.
      return ratedEngine(fallback)
        ? fallback
        : (ticket.componentName ?? fallback);
    case 'heat-recovery':
      return fallback;
  }
}

export function partsNeeded(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
  orders: IShoppingList | undefined,
  /** Spare parts to hold on top of the open repairs. */
  spares: readonly IPartNeed[] = [],
): readonly IPartNeed[] {
  const needs = new Map<string, IPartNeed>();
  for (const spare of spares) {
    const known = needs.get(spare.partId)?.quantity ?? 0;
    needs.set(spare.partId, { ...spare, quantity: known + spare.quantity });
  }
  for (const ticket of (queue ?? []).filter(isActiveRepairTicket)) {
    for (const part of ticket.partsRequired) {
      if (part.matched || part.quantity <= 0) continue;
      const partId = partIdFor(part.partId);
      const known = needs.get(partId);
      needs.set(partId, {
        partId,
        partName: known?.partName ?? partName(ticket, part.partId),
        quantity: (known?.quantity ?? 0) + part.quantity,
        isConsumable: ticket.kind === 'ammo',
      });
    }
  }
  const covered = new Map(countParts(inventory));
  for (const order of orders?.items ?? []) {
    if (order.status === 'delivered') continue;
    const partId = partIdFor(order.partId);
    covered.set(partId, (covered.get(partId) ?? 0) + order.quantity);
  }
  const short = new Map(
    exactNeedsFirst(Array.from(needs.values())).map((need) => [
      need.partId,
      takeFromCounts(covered, need.partId, need.quantity),
    ]),
  );
  return Array.from(needs.values())
    .map((need) => ({ ...need, quantity: short.get(need.partId) ?? 0 }))
    .filter((need) => need.quantity > 0);
}

/**
 * Ids of the open tickets whose parts are all on hand. Each takes its parts in
 * work order, so one part is not promised twice. Stock itself is not changed.
 */
export function ticketsFilledFromStores(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
): ReadonlySet<string> {
  let stock = inventory ?? [];
  const filled = new Set<string>();
  for (const ticket of inWorkOrder(
    (queue ?? []).filter(isActiveRepairTicket),
  )) {
    if (!hasRequiredParts(stock, ticket.partsRequired)) continue;
    stock = consumeRequiredParts(stock, ticket.partsRequired);
    filled.add(ticket.ticketId);
  }
  return filled;
}
