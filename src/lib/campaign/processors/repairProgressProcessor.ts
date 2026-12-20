import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { hasRequiredParts } from '@/lib/campaign/partsInventory';

import {
  DayPhase,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import {
  completeRepairTicket,
  isActiveRepairTicket,
  pruneTerminalRepairTickets,
} from '../repair/repairTicketLifecycle';

const DEFAULT_DAILY_REPAIR_HOURS = 8;

/** Subtracting tenths of an hour can leave a fraction of a machine unit at
 * the end of a shift. For example 1.4 + 2.6 + 4 hours must finish today.
 * Bound the subtraction error by the shift and the number of tickets.
 * @spec openspec/specs/repair-maintenance/spec.md
 */
function hoursLeft(hours: number, work: number, ticketCount: number): number {
  const remaining = hours - work;
  return remaining <= Number.EPSILON * DEFAULT_DAILY_REPAIR_HOURS * ticketCount
    ? 0
    : remaining;
}

type ICampaignWithRepairProgress = ICampaign & {
  readonly partsInventory?: IPartsInventory;
  readonly repairQueue?: readonly IRepairTicket[];
  readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;
};

export const repairProgressProcessor: IDayProcessor = {
  id: 'repair-progress',
  phase: DayPhase.UNITS,
  displayName: 'Repair Progress',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    const extended = campaign as ICampaignWithRepairProgress;
    const originalQueue = extended.repairQueue ?? [];
    const queue = pruneTerminalRepairTickets(extended);
    if (originalQueue.length === 0) {
      return { events: [], campaign };
    }

    let remainingHours = DEFAULT_DAILY_REPAIR_HOURS;
    let inventory = extended.partsInventory ?? [];
    const unitCombatStates: Record<string, IUnitCombatState> = {
      ...campaign.unitCombatStates,
    };
    const events: IDayEvent[] = [];
    let changed = queue.length !== originalQueue.length;

    const nextQueue = sortQueue(queue).map((ticket) => {
      if (!isActiveRepairTicket(ticket)) {
        return ticket;
      }

      if (!hasRequiredParts(inventory, ticket.partsRequired)) {
        changed = changed || ticket.status !== 'parts-needed';
        events.push({
          type: 'repair_blocked',
          description: `Repair blocked for ${ticket.unitId}: missing parts`,
          severity: 'warning',
          data: { ticketId: ticket.ticketId, unitId: ticket.unitId },
        });
        return { ...ticket, status: 'parts-needed' as const };
      }

      if (remainingHours <= 0) {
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
        extended.unitMaxStates?.[ticket.unitId],
        date.toISOString(),
      );
      // Parts were checked before allocating work; terminal tickets were skipped.
      if (completion.kind === 'blocked') return ticket;
      inventory = completion.inventory;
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

function sortQueue(queue: readonly IRepairTicket[]): readonly IRepairTicket[] {
  return [...queue].sort((a, b) => {
    const priorityA = a.priority ?? Number.MAX_SAFE_INTEGER;
    const priorityB = b.priority ?? Number.MAX_SAFE_INTEGER;
    if (priorityA !== priorityB) return priorityA - priorityB;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function restoreOriginalOrder(
  original: readonly IRepairTicket[],
  processed: readonly IRepairTicket[],
): readonly IRepairTicket[] {
  const byId = new Map(processed.map((ticket) => [ticket.ticketId, ticket]));
  return original.map((ticket) => byId.get(ticket.ticketId) ?? ticket);
}
