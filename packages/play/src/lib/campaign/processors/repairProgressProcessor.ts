import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { countParts, stockCovers } from '@/lib/campaign/partsInventory';
import { plural } from '@/utils/formatting/plural';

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
import { planetWork } from '../maintenance/planetWork';
import { torsoToRebuildFirst } from '../repair/blownOffLimb';
import {
  jobInStock,
  jobWithout,
  withOneJobPerPlace,
} from '../repair/oneJobPerPlace';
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
    if (originalQueue.length === 0) {
      return { events: [], campaign };
    }
    const pruned = pruneTerminalRepairTickets(campaign);
    const { queue, units: joined } = withOneJobPerPlace(pruned, campaign, date);

    let remainingHours: number =
      DEFAULT_DAILY_REPAIR_HOURS - maintenanceShiftHours(campaign, date);
    let inventory = campaign.partsInventory ?? [];
    let stock = countParts(inventory);
    const compatibleAmmo = campaign.options?.compatibleAmmunition ?? false;
    const unitCombatStates: Record<string, IUnitCombatState> = {
      ...campaign.unitCombatStates,
    };
    const events = Array.from(
      joined,
      ([unitId, { before, after }]): IDayEvent => ({
        type: 'repair_jobs_joined',
        description: `Repairs of ${unitId}: ${before} jobs joined into ${after}`,
        severity: 'info',
        data: { unitId, before, after },
      }),
    );
    // How many repairs of each unit wait for parts.
    const waiting = new Map<string, number>();
    const wait = ({ unitId }: IRepairTicket) =>
      waiting.set(unitId, (waiting.get(unitId) ?? 0) + 1);
    let changed = queue !== originalQueue;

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

      // All of the ticket's work, or what stores have the parts for.
      const job = stockCovers(stock, ticket.partsRequired, compatibleAmmo)
        ? ticket
        : jobInStock(ticket, stock, compatibleAmmo);
      if (!job) {
        changed = changed || ticket.status !== 'parts-needed';
        wait(ticket);
        return { ...ticket, status: 'parts-needed' as const };
      }

      if (remainingHours <= 0 || waitsForTorso(ticket)) {
        return ticket;
      }

      const ticketRemaining = job.remainingHours ?? job.expectedHours;
      // Bad planets make each hour of the job take longer out of the shift.
      const { timeFactor } = planetWork(campaign, ticket.unitId, date);
      const work = Math.min(ticketRemaining, remainingHours / timeFactor);
      remainingHours = hoursLeft(
        remainingHours,
        work * timeFactor,
        queue.length,
      );
      const nextRemaining = hoursLeft(ticketRemaining, work, queue.length);
      changed = true;

      // Only a job with work still on hand reports the hours left.
      const reportProgress = (left?: { readonly remainingHours: number }) =>
        events.push({
          type: 'repair_progress',
          description: `Repair progressed for ${ticket.unitId}`,
          severity: 'info',
          data: {
            ticketId: ticket.ticketId,
            unitId: ticket.unitId,
            hoursApplied: work,
            ...left,
          },
        });

      if (nextRemaining > 0) {
        reportProgress({ remainingHours: nextRemaining });
        return {
          ...ticket,
          status: 'in-progress' as const,
          remainingHours:
            (ticket.remainingHours ?? ticket.expectedHours) - work,
        };
      }

      const completion = completeRepairTicket(
        job,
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
      if (job !== ticket) {
        reportProgress();
        wait(ticket);
        return jobWithout(ticket, job);
      }
      events.push({
        type: 'repair_completed',
        description: `Repair completed for ${ticket.unitId}`,
        severity: 'info',
        data: { ticketId: ticket.ticketId, unitId: ticket.unitId },
      });
      return completion.ticket;
    });

    for (const [unitId, count] of Array.from(waiting))
      events.push({
        type: 'repair_blocked',
        description: `Repair blocked for ${unitId}: ${plural(count, 'repair')} ${count === 1 ? 'waits' : 'wait'} for parts`,
        severity: 'warning',
        data: { unitId, ticketCount: count },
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
