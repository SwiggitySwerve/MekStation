/**
 * Solo workshop orders: a full service per damaged roster unit plus one order
 * per repair target, quoted from real tickets. The repair processor completes
 * whole tickets against stock on hand plus purchases of the exact deficit.
 * Work that cannot be verified against a recorded maximum, or that would
 * restore more than is missing, is blocked rather than charged.
 */
import type { IDesignTechnology } from '@/lib/finances/equipmentPrice';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ISoloRecoveryStock } from '@/types/campaign/SoloRecovery';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { partIdFor } from '@/lib/campaign/partIdentity';
import {
  countFitting,
  countParts,
  coverNeeds,
  exactNeedsFirst,
  takeFromCounts,
} from '@/lib/campaign/partsInventory';
import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import { torsoToRebuildFirst } from '@/lib/campaign/repair/blownOffLimb';
import { needsBesideSpares } from '@/lib/campaign/repair/partsNeeded';
import { unitLocationDisplayLabel } from '@/lib/campaign/repair/repairLabels';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { supplyPrice } from '@/lib/campaign/repair/supplyPrice';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import { isBeyondRepair } from '@/lib/finances/beyondRepair';
import { plural } from '@/utils/formatting/plural';
import { isTrooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';

import type { ISoloRecoveryWork } from './soloRecoveryWork';

import {
  duplicateTicketIds,
  placeName,
  unitTargets,
  type WorkKind,
  type ITarget,
} from './soloWorkshopTargets';

export function soloWorkshopOrders(
  campaign: ICampaign,
  units: readonly IRosterUnitProjection[],
  verifiedDesigns: ReadonlyMap<string, IDesignTechnology>,
): ISoloRecoveryWork[] {
  const queue = campaign.repairQueue ?? [];
  const duplicateIds = duplicateTicketIds(queue);
  return units.flatMap((unit) => {
    const design = verifiedDesigns.get(unit.unitId);
    const state = campaign.unitCombatStates[unit.unitId];
    const max = campaign.unitMaxStates?.[unit.unitId];
    if (!state || isBeyondRepair(state, max)) return [];
    const targets = unitTargets(
      queue,
      unit.unitId,
      state,
      max,
      duplicateIds,
      design !== undefined,
    );
    if (targets.length === 0) return [];
    const service = quote(
      campaign,
      unit,
      design,
      'service',
      'Full service',
      targets,
    );
    const [only, ...others] = targets;
    const singles =
      only && others.length === 0 && only.kind !== 'ammo'
        ? []
        : targets.map((t) =>
            quote(
              campaign,
              unit,
              design,
              t.kind === 'ammo' ? 'reload' : 'repair',
              t.label,
              [afterTorso(t, state)],
            ),
          );
    return [service, ...singles];
  });
}

/** The target, refused while the side torso its arm hangs on is destroyed. */
function afterTorso(target: ITarget, state: IUnitCombatState): ITarget {
  const [torso] = target.tickets.flatMap(
    (ticket) => torsoToRebuildFirst(state, ticket) ?? [],
  );
  return torso && !target.blocked
    ? {
        ...target,
        blocked: `${unitLocationDisplayLabel(torso)} has to be rebuilt first.`,
      }
    : target;
}

function quote(
  campaign: ICampaign,
  unit: IRosterUnitProjection,
  design: IDesignTechnology | undefined,
  kind: ISoloRecoveryWork['kind'],
  label: string,
  targets: readonly ITarget[],
): ISoloRecoveryWork {
  const tickets = targets.flatMap((t) => t.tickets);
  const hours = tickets.reduce(
    (sum, t) => sum + (t.remainingHours ?? t.expectedHours),
    0,
  );
  const base = {
    kind,
    unitId: unit.unitId,
    title: `${label} · ${unit.unitName}`,
    details: [] as string[],
  };
  const blocked = targets.find((t) => t.blocked)?.blocked;
  if (blocked) return { ...base, cost: 0, days: 0, stock: [], blocked };

  const stock = stockFor(campaign, tickets, design ?? {});
  const cost = stock.reduce((sum, item) => sum + item.cost, 0);
  if (
    !Number.isSafeInteger(cost * 100) ||
    stock.some(
      (s) =>
        !Number.isSafeInteger(s.available) ||
        s.available < 0 ||
        !Number.isSafeInteger(s.cost * 100) ||
        s.cost < 0,
    )
  )
    return {
      ...base,
      cost: 0,
      days: 0,
      stock: [],
      blocked: 'Check the stock count and purchase price before ordering.',
    };
  base.details = [
    ...tickets.map(ticketDetail),
    `${formatTechHours(hours)} tech-hours`,
  ];
  const purchased = stock
    .filter((s) => s.buy > 0)
    .map(
      (s): IPartsInventoryItem => ({
        inventoryId: `solo-supply-${s.partId}`,
        partId: s.partId,
        partName: s.partId,
        quantity: s.buy,
        source: 'acquisition',
        acquiredAt: campaign.currentDate.toISOString(),
      }),
    );
  const ids = new Set(tickets.map((t) => t.ticketId));
  const unfinished = (c: ICampaign) =>
    (c.repairQueue ?? []).some(
      (t) => ids.has(t.ticketId) && isActiveRepairTicket(t),
    );
  let work: ICampaign = {
    ...campaign,
    repairQueue: tickets,
    partsInventory: [...(campaign.partsInventory ?? []), ...purchased],
  };
  // Each workday completes a ticket or spends the whole shift, so this bounds the loop.
  const maxDays = tickets.length + Math.ceil(hours) + 1;
  // The processor prunes tickets finished on earlier days, so keep each latest copy.
  const done = new Map<string, IRepairTicket>();
  let days = 0;
  while (unfinished(work) && days < maxDays) {
    work = repairProgressProcessor.process(
      work,
      addCampaignDays(campaign.currentDate, days + 1),
    ).campaign;
    for (const ticket of work.repairQueue ?? [])
      done.set(ticket.ticketId, ticket);
    days += 1;
  }
  if (unfinished(work))
    return {
      ...base,
      cost: 0,
      days: 0,
      stock: [],
      blocked: 'The workshop could not finish this work',
    };

  return {
    ...base,
    cost,
    days,
    stock,
    workshop: {
      repairQueue: (campaign.repairQueue ?? []).map((t) =>
        ids.has(t.ticketId) ? (done.get(t.ticketId) ?? t) : t,
      ),
      unitCombatStates: work.unitCombatStates,
      partsInventory: work.partsInventory ?? [],
    },
  };
}

function stockFor(
  campaign: ICampaign,
  tickets: readonly IRepairTicket[],
  design: IDesignTechnology,
): ISoloRecoveryStock[] {
  const needed = new Map<string, { kind: WorkKind; quantity: number }>();
  const held = countParts(campaign.partsInventory);
  const onHand = new Map(held);
  for (const { ticket, part } of needsBesideSpares(tickets, onHand)) {
    const entry = needed.get(part.partId) ?? {
      kind: ticket.kind as WorkKind,
      quantity: 0,
    };
    needed.set(part.partId, {
      ...entry,
      quantity: entry.quantity + part.quantity,
    });
  }
  const spares = Array.from(held).flatMap(([partId, available]) => {
    const use = available - (onHand.get(partId) ?? 0);
    return use > 0 ? [{ partId, available, use, buy: 0, cost: 0 }] : [];
  });
  const needs = [...needed].map(([partId, need]) => ({ partId, ...need }));
  const compatibleAmmo = campaign.options.compatibleAmmunition ?? false;
  // Two ticket names can mean one part; its stock is used once.
  const wanted = exactNeedsFirst(needs).map((need) => ({
    ...need,
    stocked: partIdFor(need.partId),
  }));
  const short = coverNeeds(
    new Map(onHand),
    wanted.map(({ stocked, quantity }) => ({ partId: stocked, quantity })),
    compatibleAmmo,
  );
  const others = wanted.map(({ partId, stocked, kind, quantity }, index) => {
    const buy = short[index] ?? 0;
    const use = quantity - buy;
    // Compatible ammunition on hand counts as available to the bin.
    const exact = countFitting(onHand, stocked);
    const available = compatibleAmmo ? Math.max(exact, use) : exact;
    takeFromCounts(onHand, stocked, quantity);
    const cost = supplyPrice(campaign.options, kind, partId, buy, design);
    return { partId, available, use, buy, cost };
  });
  return [...spares, ...others];
}

function ticketDetail(ticket: IRepairTicket): string {
  switch (ticket.kind) {
    case 'armor':
      return `Restore ${ticket.pointsToRestore} armor points on ${placeName(ticket)}`;
    case 'structure':
      if (isTrooperLocation(ticket.location ?? ''))
        return `Take in ${plural(ticket.pointsToRestore ?? 0, 'replacement trooper')}`;
      return `Restore ${ticket.pointsToRestore} structure points on ${ticket.location}`;
    case 'component':
      return ticket.partsRequired.length > 0
        ? `Replace ${ticket.componentName} (${ticket.location})`
        : `${ticket.componentName} (${ticket.location})`;
    case 'ammo':
      return `Load ${ticket.pointsToRestore} rounds into ${ticket.ammoBinId}`;
    case 'heat-recovery':
      return 'Heat recovery';
  }
}
