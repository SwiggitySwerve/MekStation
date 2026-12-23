/**
 * Solo workshop orders: a full service per damaged roster unit plus one order
 * per repair target, quoted from real tickets. The repair processor completes
 * whole tickets against stock on hand plus purchases of the exact deficit.
 * Work that cannot be verified against a recorded maximum, or that would
 * restore more than is missing, is blocked rather than charged.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/repair-maintenance/spec.md
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ISoloRecoveryStock } from '@/types/campaign/SoloRecovery';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { partIdFor } from '@/lib/campaign/partIdentity';
import { countParts } from '@/lib/campaign/partsInventory';
import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import {
  equipmentPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';

import type { ISoloRecoveryWork } from './soloRecoveryWork';

import { SOLO_SUPPLY_RATES } from './soloWorkshopRates';
import {
  duplicateTicketIds,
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
    if (
      unit.readiness === 'Destroyed' ||
      deriveRosterReadiness(state, max) === 'Destroyed'
    )
      return [];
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
    const singles =
      targets.length === 1 && targets[0].kind !== 'ammo'
        ? []
        : targets.map((t) =>
            quote(
              campaign,
              unit,
              design,
              t.kind === 'ammo' ? 'reload' : 'repair',
              t.label,
              [t],
            ),
          );
    return [service, ...singles];
  });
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
  for (const ticket of tickets) {
    for (const part of ticket.partsRequired) {
      if (part.matched || part.quantity <= 0) continue;
      const entry = needed.get(part.partId) ?? {
        kind: ticket.kind as WorkKind,
        quantity: 0,
      };
      needed.set(part.partId, {
        ...entry,
        quantity: entry.quantity + part.quantity,
      });
    }
  }
  const onHand = new Map(countParts(campaign.partsInventory));
  const { payForRepairs, payForAmmunition, acquisitionCostMultiplier } =
    campaign.options;
  return [...needed].map(([partId, { kind, quantity }]) => {
    const stocked = partIdFor(partId);
    const available = onHand.get(stocked) ?? 0;
    const use = Math.min(available, quantity);
    // Two ticket names can mean one part; its stock is used once.
    onHand.set(stocked, available - use);
    const buy = quantity - use;
    const pays = kind === 'ammo' ? payForAmmunition : payForRepairs;
    const cost = pays
      ? Math.round(
          buy *
            SOLO_SUPPLY_RATES[kind] *
            acquisitionCostMultiplier *
            equipmentPriceMultiplier(campaign.options, partId, design),
        )
      : 0;
    return { partId, available, use, buy, cost };
  });
}

function ticketDetail(ticket: IRepairTicket): string {
  switch (ticket.kind) {
    case 'armor':
      return `Restore ${ticket.pointsToRestore} armor points on ${ticket.location}`;
    case 'structure':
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
