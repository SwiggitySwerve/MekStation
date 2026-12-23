/** Parts that open repair tickets still need after stores and open orders. */
import type { IShoppingList } from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { partIdFor } from '../partIdentity';
import { countParts } from '../partsInventory';
import { isActiveRepairTicket } from './repairTicketLifecycle';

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
      return ticket.componentName ?? fallback;
    case 'heat-recovery':
      return fallback;
  }
}

export function partsNeeded(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
  orders: IShoppingList | undefined,
): readonly IPartNeed[] {
  const needs = new Map<string, IPartNeed>();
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
  return Array.from(needs.values())
    .map((need) => ({
      ...need,
      quantity: need.quantity - (covered.get(need.partId) ?? 0),
    }))
    .filter((need) => need.quantity > 0);
}
