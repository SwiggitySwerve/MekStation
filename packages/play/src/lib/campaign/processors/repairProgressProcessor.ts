import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { countParts, stockCovers } from '@/lib/campaign/partsInventory';

import {
  DayPhase,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import {
  DEFAULT_DAILY_REPAIR_HOURS,
  maintenanceShiftHours,
} from '../maintenance/maintenanceHours';
import { torsoToRebuildFirst } from '../repair/blownOffLimb';
import {
  completeRepairTicket,
  inWorkOrder,
  isActiveRepairTicket,
  pruneTerminalRepairTickets,
} from '../repair/repairTicketLifecycle';

/** Subtracting tenths of an hour can leave a fraction of a machine unit at
 * the end of a shift. For example 1.4 + 2.6 + 4 hours must finish today.
 * Bound the subtraction error by the shift and the number of tickets.
 */
function hoursLeft(hours: number, work: number, ticketCount: number): number {
  const remaining = hours - work;
  return remaining <= Number.EPSILON * DEFAULT_DAILY_REPAIR_HOURS * ticketCount
    ? 0
    : remaining;
}

export const repairProgressProcessor: IDayProcessor = {
  id: 'repair-progress',
  phase: DayPhase.UNITS,
  displayName: 'Repair Progress',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    const originalQueue = campaign.repairQueue ?? [];
    const queue = pruneTerminalRepairTickets(campaign);
    if (originalQueue.length === 0) {
      return { events: [], campaign };
    }

    let remainingHours: number =
      DEFAULT_DAILY_REPAIR_HOURS - maintenanceShiftHours(campaign, date);
    let inventory = campaign.partsInventory ?? [];
    let stock = countParts(inventory);
    const compatibleAmmo = campaign.options?.compatibleAmmunition ?? false;
    const unitCombatStates: Record<string, IUnitCombatState> = {
      ...campaign.unitCombatStates,
    };
    const events: IDayEvent[] = [];
    let changed = queue.length !== originalQueue.length;

    const waitsForTorso = (ticket: IRepairTicket): boolean => {
      const state = unitCombatStates[ticket.unitId];
      return !!state && torsoToRebuildFirst(state, ticket) !== undefined;
    };
    // The torso comes first, so that one shift can do both.
    const order = inWorkOrder(queue).toSorted(
      (a, b) => Number(waitsForTorso(a)) - Number(waitsForTorso(b)),
    );
    const nextQueue = order.map((ticket) => {
      if (!isActiveRepairTicket(ticket)) {
        return ticket;
      }

      if (!stockCovers(stock, ticket.partsRequired, compatibleAmmo)) {
        changed = changed || ticket.status !== 'parts-needed';
        events.push({
          type: 'repair_blocked',
          description: `Repair blocked for ${ticket.unitId}: missing parts`,
          severity: 'warning',
          data: { ticketId: ticket.ticketId, unitId: ticket.unitId },
        });
        return { ...ticket, status: 'parts-needed' as const };
      }

      if (remainingHours <= 0 || waitsForTorso(ticket)) {
        return ticket;
      }

      const ticketRemaining = ticket.remainingHours ?? ticket.expectedHours;
      const work = Math.min(ticketRemaining, remainingHours);
      remainingHours = hoursLeft(remainingHours, work, queue.length);
      const nextRemaining = hoursLeft(ticketRemaining, work, queue.length);
      changed = true;

      if (nextRemaining > 0) {
        events.push({
          type: 'repair_progress',
          description: `Repair progressed for ${ticket.unitId}`,
          severity: 'info',
          data: {
            ticketId: ticket.ticketId,
            unitId: ticket.unitId,
            hoursApplied: work,
            remainingHours: nextRemaining,
          },
        });
        return {
          ...ticket,
          status: 'in-progress' as const,
          remainingHours: nextRemaining,
        };
      }

      const completion = completeRepairTicket(
        ticket,
        inventory,
        unitCombatStates[ticket.unitId],
        campaign.unitMaxStates?.[ticket.unitId],
        date.toISOString(),
        compatibleAmmo,
      );
      // Parts were checked before allocating work; terminal tickets were skipped.
      if (completion.kind === 'blocked') return ticket;
      inventory = completion.inventory;
      stock = countParts(inventory);
      if (completion.state) unitCombatStates[ticket.unitId] = completion.state;
      events.push({
        type: 'repair_completed',
        description: `Repair completed for ${ticket.unitId}`,
        severity: 'info',
        data: { ticketId: ticket.ticketId, unitId: ticket.unitId },
      });
      return completion.ticket;
    });

    if (!changed) {
      return { events, campaign };
    }

    return {
      events,
      campaign: {
        ...campaign,
        repairQueue: restoreOriginalOrder(queue, nextQueue),
        unitCombatStates,
        partsInventory: inventory,
      },
    };
  },
};

function restoreOriginalOrder(
  original: readonly IRepairTicket[],
  processed: readonly IRepairTicket[],
): readonly IRepairTicket[] {
  const byId = new Map(processed.map((ticket) => [ticket.ticketId, ticket]));
  return original.map((ticket) => byId.get(ticket.ticketId) ?? ticket);
}
