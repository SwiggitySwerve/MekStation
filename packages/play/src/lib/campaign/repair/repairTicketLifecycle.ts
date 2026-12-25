import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type {
  IRepairTicket,
  RepairTicketStatus,
} from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import {
  consumeRequiredParts,
  hasRequiredParts,
} from '@/lib/campaign/partsInventory';
import { isCenterTorso } from '@/types/campaign/UnitCombatState';

import { returnRepairedWreck } from './beyondRepair';
import { blownOffLimbs, withLimbReattached } from './blownOffLimb';
import { withoutReplacedComponent } from './repairQueueBuilder';

/**
 * Canonical transition table for repair ticket statuses.
 * `completed` and `cancelled` are terminal absorbing states.
 */
const REPAIR_TICKET_TRANSITIONS: Readonly<
  Record<RepairTicketStatus, readonly RepairTicketStatus[]>
> = Object.freeze({
  queued: Object.freeze([
    'in-progress',
    'parts-needed',
    'completed',
    'cancelled',
  ] as const),
  'in-progress': Object.freeze([
    'queued',
    'parts-needed',
    'completed',
    'cancelled',
  ] as const),
  'parts-needed': Object.freeze([
    'queued',
    'in-progress',
    'completed',
    'cancelled',
  ] as const),
  completed: Object.freeze([] as const),
  cancelled: Object.freeze([] as const),
});

export function canTransitionRepairTicketStatus(
  from: RepairTicketStatus,
  to: RepairTicketStatus,
): boolean {
  if (!Object.hasOwn(REPAIR_TICKET_TRANSITIONS, from)) return false;
  return REPAIR_TICKET_TRANSITIONS[from].includes(to);
}

export function applyCompletedRepair(
  state: IUnitCombatState,
  ticket: IRepairTicket,
  maxState: IUnitMaxState | undefined,
  updatedAt: string,
): IUnitCombatState {
  return returnRepairedWreck(
    repairedState(state, ticket, maxState, updatedAt),
    maxState,
  );
}

/** The record with this one ticket's work done. */
function repairedState(
  state: IUnitCombatState,
  ticket: IRepairTicket,
  maxState: IUnitMaxState | undefined,
  updatedAt: string,
): IUnitCombatState {
  switch (ticket.kind) {
    case 'armor':
      return repairNumericLocation(
        state,
        'currentArmorPerLocation',
        ticket,
        maxState?.maxArmorPerLocation,
        updatedAt,
      );
    case 'structure':
      return repairStructure(state, ticket, maxState, updatedAt);
    case 'ammo':
      return restockAmmo(state, ticket, maxState, updatedAt);
    case 'component':
      return {
        ...withLimbReattached(state, ticket),
        destroyedComponents: withoutReplacedComponent(
          state.destroyedComponents,
          ticket,
        ),
        lastUpdated: updatedAt,
      };
    case 'heat-recovery':
      return coolUnit(state, updatedAt);
    default: {
      const unreachable: never = ticket.kind;
      throw new Error(`Unhandled repair ticket kind: ${String(unreachable)}`);
    }
  }
}

function repairNumericLocation(
  state: IUnitCombatState,
  field: 'currentArmorPerLocation' | 'currentStructurePerLocation',
  ticket: IRepairTicket,
  maxValues: Readonly<Record<string, number>> | undefined,
  updatedAt: string,
): IUnitCombatState {
  const location = ticket.location;
  if (!location) return { ...state, lastUpdated: updatedAt };
  const current = state[field];
  const currentValue = current[location] ?? 0;
  const maxValue =
    maxValues?.[location] ?? currentValue + (ticket.pointsToRestore ?? 0);
  return {
    ...state,
    [field]: {
      ...current,
      [location]: Math.min(
        maxValue,
        currentValue + (ticket.pointsToRestore ?? 0),
      ),
    },
    lastUpdated: updatedAt,
  };
}

function repairStructure(
  state: IUnitCombatState,
  ticket: IRepairTicket,
  maxState: IUnitMaxState | undefined,
  updatedAt: string,
): IUnitCombatState {
  const repaired = repairNumericLocation(
    state,
    'currentStructurePerLocation',
    ticket,
    maxState?.maxStructurePerLocation,
    updatedAt,
  );
  const location = ticket.location;
  // Work on the structure of a limb that lies beside the unit does not put it
  // back on.
  const destroyedLocations =
    location && !blownOffLimbs(state).includes(location)
      ? repaired.destroyedLocations.filter((loc) => loc !== location)
      : repaired.destroyedLocations;
  return {
    ...repaired,
    destroyedLocations,
    // Only a rebuilt center torso brings back a unit that could not fight. A
    // recovered wreck instead waits until nothing on it is broken.
    combatReady:
      state.combatReady ||
      (!state.wreckRecovered &&
        location !== undefined &&
        isCenterTorso(location) &&
        // A location with no record converts to NaN, which is not above zero.
        Number(repaired.currentStructurePerLocation[location]) > 0),
  };
}

function restockAmmo(
  state: IUnitCombatState,
  ticket: IRepairTicket,
  maxState: IUnitMaxState | undefined,
  updatedAt: string,
): IUnitCombatState {
  const binId = ticket.ammoBinId;
  if (!binId) return { ...state, lastUpdated: updatedAt };
  const current = state.ammoRemaining[binId] ?? 0;
  const maxRounds =
    maxState?.maxAmmoPerBin[binId] ?? current + (ticket.pointsToRestore ?? 0);
  return {
    ...state,
    ammoRemaining: {
      ...state.ammoRemaining,
      [binId]: Math.min(
        maxRounds,
        current + (ticket.pointsToRestore ?? maxRounds),
      ),
    },
    lastUpdated: updatedAt,
  };
}

export function coolUnit(
  state: IUnitCombatState,
  updatedAt: string,
): IUnitCombatState {
  return { ...state, heatEnd: 0, lastUpdated: updatedAt };
}

/** Shared by canonical tickets and old projected bay rows. */
export function isActiveRepairTicket<
  T extends { readonly status: IRepairTicket['status'] | 'done' },
>(
  ticket: T,
): ticket is T & {
  readonly status: Exclude<T['status'], 'completed' | 'cancelled' | 'done'>;
} {
  switch (ticket.status) {
    case 'queued':
    case 'in-progress':
    case 'parts-needed':
      return true;
    case 'completed':
    case 'cancelled':
    case 'done':
      return false;
    default: {
      const unreachable: never = ticket.status;
      void unreachable;
      return false;
    }
  }
}

/** The order open tickets are worked in: player priority, then age. */
export function inWorkOrder(
  queue: readonly IRepairTicket[],
): readonly IRepairTicket[] {
  return [...queue].sort((a, b) => {
    const priorityA = a.priority ?? Number.MAX_SAFE_INTEGER;
    const priorityB = b.priority ?? Number.MAX_SAFE_INTEGER;
    if (priorityA !== priorityB) return priorityA - priorityB;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function completeRepairTicket(
  ticket: IRepairTicket,
  inventory: IPartsInventory | undefined,
  state: IUnitCombatState | undefined,
  maxState: IUnitMaxState | undefined,
  updatedAt: string,
  /** The campaign's `compatibleAmmunition` option. */
  compatibleAmmo = false,
):
  | {
      readonly kind: 'blocked';
      readonly reason: 'ticket-terminal' | 'missing-parts';
    }
  | {
      readonly kind: 'completed';
      readonly ticket: IRepairTicket;
      readonly inventory: IPartsInventory;
      readonly state: IUnitCombatState | undefined;
    } {
  if (!canTransitionRepairTicketStatus(ticket.status, 'completed'))
    return { kind: 'blocked', reason: 'ticket-terminal' };
  if (!hasRequiredParts(inventory, ticket.partsRequired, compatibleAmmo))
    return { kind: 'blocked', reason: 'missing-parts' };
  return {
    kind: 'completed',
    ticket: {
      ...ticket,
      status: 'completed',
      remainingHours: 0,
      completedAt: updatedAt,
    },
    inventory: consumeRequiredParts(
      inventory,
      ticket.partsRequired,
      compatibleAmmo,
    ),
    state: state
      ? applyCompletedRepair(state, ticket, maxState, updatedAt)
      : undefined,
  };
}

/** Keep referenced terminal tickets as the queue builder's deduplication records. */
export function pruneTerminalRepairTickets(
  campaign: Pick<
    ICampaign,
    'repairQueue' | 'pendingBattleOutcomes' | 'recentlyAppliedOutcomes'
  >,
): readonly IRepairTicket[] {
  const queue = campaign.repairQueue ?? [];
  const referencedMatches = new Set(
    [
      ...(campaign.pendingBattleOutcomes ?? []),
      ...(campaign.recentlyAppliedOutcomes ?? []),
    ].map((outcome) => outcome.matchId),
  );
  const retained = queue.filter(
    (ticket) =>
      isActiveRepairTicket(ticket) ||
      (ticket.matchId !== null && referencedMatches.has(ticket.matchId)),
  );
  return retained.length === queue.length ? queue : retained;
}
