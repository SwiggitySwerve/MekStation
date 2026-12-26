/** Parts that open repair tickets still need after stores and open orders. */
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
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
import { jobInStock } from './oneJobPerPlace';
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

/** The orders that will bring parts to stores; a refit's part is spoken for. */
const comingToStores = (
  orders: IShoppingList | undefined,
): readonly IAcquisitionRequest[] =>
  (orders?.items ?? []).filter(
    ({ status, refitOrderId }) => status !== 'delivered' && !refitOrderId,
  );

/** How many of each part stores hold or an open order will bring. */
function storedAndOrdered(
  inventory: IPartsInventory | undefined,
  orders: IShoppingList | undefined,
): Map<string, number> {
  const covered = new Map(countParts(inventory));
  for (const order of comingToStores(orders)) {
    const partId = stockIdOf(order);
    covered.set(partId, (covered.get(partId) ?? 0) + order.quantity);
  }
  return covered;
}

/**
 * The share of `partsNeeded` that is `unitId`'s. A part on order names no
 * unit: like a stored one it goes to the ticket that is worked on first.
 */
export function unitPartsNeeded(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
  orders: IShoppingList | undefined,
  unitId: string,
  compatibleAmmo = false,
): readonly IPartNeed[] {
  const covered = storedAndOrdered(inventory, orders);
  const wanted = needsBesideSpares(inWorkOrder(queue ?? []), covered).map(
    ({ ticket, part }) => ({
      unitId: ticket.unitId,
      partId: partIdFor(part.partId),
      partName: partName(ticket, part.partId),
      quantity: part.quantity,
      isConsumable: ticket.kind === 'ammo',
    }),
  );
  const short = coverNeeds(covered, wanted, compatibleAmmo);
  const needs = new Map<string, IPartNeed>();
  wanted.forEach(({ unitId: owner, ...need }, index) => {
    const quantity = short[index] ?? 0;
    if (owner !== unitId || quantity <= 0) return;
    const known = needs.get(need.partId) ?? { ...need, quantity: 0 };
    needs.set(need.partId, { ...known, quantity: known.quantity + quantity });
  });
  return Array.from(needs.values());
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
  const covered = storedAndOrdered(inventory, orders);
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
 * work order, so one part is not promised twice, and an armor or reload job
 * takes what there is of them (`jobInStock`). Stock itself is not changed.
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
    const isFilled = hasRequiredParts(
      stock,
      ticket.partsRequired,
      compatibleAmmo,
    );
    const job = isFilled
      ? ticket
      : jobInStock(ticket, countParts(stock), compatibleAmmo);
    if (!job) continue;
    stock = consumeRequiredParts(stock, job.partsRequired, compatibleAmmo);
    if (isFilled) filled.add(ticket.ticketId);
  }
  return filled;
}

/**
 * The open tickets that stores cannot fill and open orders will, each with the
 * day its last part arrives, or undefined while no supplier has been found.
 * Parts go to the tickets in work order, as they will when they are here.
 */
export function ticketsOnOrder(
  queue: readonly IRepairTicket[] | undefined,
  inventory: IPartsInventory | undefined,
  orders: IShoppingList | undefined,
  compatibleAmmo = false,
): ReadonlyMap<string, string | undefined> {
  const coming = comingToStores(orders);
  const known = ticketsFilledFromStores(queue, inventory, compatibleAmmo);
  const waiting = new Map<string, string | undefined>();
  const days = new Set(
    coming.flatMap(({ deliveryDate }) => deliveryDate ?? []),
  );
  for (const day of [...Array.from(days).sort(), undefined]) {
    const here = coming
      .filter(
        ({ deliveryDate }) =>
          !day || (deliveryDate !== undefined && deliveryDate <= day),
      )
      .map(({ id, partId, partName: name, quantity, unitTonnage }) => ({
        inventoryId: id,
        partId,
        partName: name,
        quantity,
        source: 'acquisition' as const,
        acquiredAt: day ?? '',
        ...(unitTonnage !== undefined && { unitTonnage }),
      }));
    const filled = ticketsFilledFromStores(
      queue,
      [...(inventory ?? []), ...here],
      compatibleAmmo,
    );
    for (const id of Array.from(filled))
      if (!known.has(id) && !waiting.has(id)) waiting.set(id, day);
  }
  return waiting;
}
