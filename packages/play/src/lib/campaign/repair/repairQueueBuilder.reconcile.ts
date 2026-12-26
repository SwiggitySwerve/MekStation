/**
 * Outstanding-work reconciliation for the repair queue builder.
 *
 * `buildTicketsFromUnitState` diffs the unit's current state against its
 * maximum, so a second battle re-derives the whole deficit, including work
 * that active tickets from an earlier battle will already restore. This
 * module removes that committed work from the state first, so the builder
 * (still the only owner of ticket shape, hours and parts) emits tickets
 * for the uncommitted remainder only.
 *
 * Active tickets (queued, in-progress, parts-needed) commit their full
 * `pointsToRestore`, because completion restores the whole recorded amount
 * however many hours remain. Completed tickets have already changed the
 * state, and cancelled tickets restore nothing, so neither commits work.
 *
 * @module lib/campaign/repair/repairQueueBuilder.reconcile
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { isBeyondRepair } from '@/lib/finances/beyondRepair';

import { lostAfterStructure, withLimbReattached } from './blownOffLimb';
import { withoutReplacedComponent } from './repairQueueBuilder';
import { isActiveRepairTicket } from './repairTicketLifecycle';

type PointField =
  | 'currentArmorPerLocation'
  | 'currentStructurePerLocation'
  | 'ammoRemaining';

/**
 * Return `state` with every active ticket's committed work for the unit
 * treated as already done: committed points raise the current value (never
 * above the maximum) and committed component swaps remove one matching
 * destroyed component each. Returns `state` itself when nothing is
 * committed, so the uncommitted path builds exactly what it did before.
 */
export function subtractOutstandingRepairWork(
  state: IUnitCombatState,
  maxState: IUnitMaxState,
  tickets: readonly IRepairTicket[],
): IUnitCombatState {
  const committed = tickets.filter(
    (ticket) => ticket.unitId === state.unitId && isActiveRepairTicket(ticket),
  );
  if (committed.length === 0) return state;

  return {
    ...state,
    currentArmorPerLocation: addCommittedPoints(
      state,
      'currentArmorPerLocation',
      maxState.maxArmorPerLocation,
      committed,
    ),
    currentStructurePerLocation: addCommittedPoints(
      state,
      'currentStructurePerLocation',
      maxState.maxStructurePerLocation,
      committed,
    ),
    ammoRemaining: addCommittedPoints(
      state,
      'ammoRemaining',
      maxState.maxAmmoPerBin,
      committed,
    ),
    // Without this, a destroyed limb with its points back would read as one that
    // was blown off.
    destroyedLocations: committed.reduce(
      (lost, ticket) =>
        ticket.kind === 'structure'
          ? { ...lost, destroyedLocations: lostAfterStructure(lost, ticket) }
          : withLimbReattached(lost, ticket),
      state,
    ).destroyedLocations,
    destroyedComponents: committed.reduce(
      withoutReplacedComponent,
      state.destroyedComponents,
    ),
  };
}

/**
 * The queue with every active battle ticket cancelled that repeats another
 * battle's ticket and whose damage is no longer there, or is wholly covered
 * by newer tickets. Older saves queued the full shortage again after each
 * battle, so the newest ticket covers it all. A ticket with no counterpart,
 * manual and maintenance orders, and units whose condition or limits are not
 * recorded, are left alone, except that a wreck left to the enemy keeps no
 * open ticket at all. Returns the same queue when nothing is surplus.
 */
export function cancelSurplusRepairTickets(
  campaign: Pick<
    ICampaign,
    'repairQueue' | 'unitCombatStates' | 'unitMaxStates'
  >,
): readonly IRepairTicket[] | undefined {
  const queue = campaign.repairQueue;
  if (!queue) return queue;
  const open = new Map<string, IUnitCombatState>();
  const surplus = new Set<IRepairTicket>();
  const battles = battlesByRepair(queue);
  for (const ticket of [...queue].reverse()) {
    const { unitId, kind } = ticket;
    const state = open.get(unitId) ?? campaign.unitCombatStates[unitId];
    const maxState = campaign.unitMaxStates?.[unitId];
    // A wreck left to the enemy: nobody can work on it any more.
    if (
      state?.leftOnField &&
      isActiveRepairTicket(ticket) &&
      isBeyondRepair(state, maxState)
    ) {
      surplus.add(ticket);
      continue;
    }
    if (
      ticket.source !== 'combat' ||
      kind === 'heat-recovery' ||
      !isActiveRepairTicket(ticket) ||
      !state ||
      !maxState ||
      isBeyondRepair(state, maxState) ||
      (battles.get(repairPlace(ticket))?.size ?? 0) < 2
    )
      continue;
    const rest = subtractOutstandingRepairWork(state, maxState, [ticket]);
    if (hasWorkFor(ticket, state, maxState)) open.set(unitId, rest);
    else surplus.add(ticket);
  }
  if (surplus.size === 0) return queue;
  return queue.map((ticket) =>
    surplus.has(ticket) ? { ...ticket, status: 'cancelled' } : ticket,
  );
}

/**
 * The queue without the open repairs a refit left nothing to repair for: the
 * part, location or ammunition bin was damaged in `before` and is not in
 * `after` at all. Returns the same queue when there are none.
 */
export function cancelRepairsOfRemovedParts(
  queue: readonly IRepairTicket[],
  before: IUnitCombatState,
  after: IUnitCombatState,
): readonly IRepairTicket[] {
  const has = (state: IUnitCombatState, ticket: IRepairTicket): boolean => {
    switch (ticket.kind) {
      case 'component':
        return (
          withoutReplacedComponent(state.destroyedComponents, ticket) !==
          state.destroyedComponents
        );
      case 'armor':
        return (ticket.location ?? '') in state.currentArmorPerLocation;
      case 'structure':
        return (ticket.location ?? '') in state.currentStructurePerLocation;
      case 'ammo':
        return (ticket.ammoBinId ?? '') in state.ammoRemaining;
      case 'heat-recovery':
        return true;
    }
  };
  const removed = (ticket: IRepairTicket): boolean =>
    ticket.unitId === before.unitId &&
    isActiveRepairTicket(ticket) &&
    has(before, ticket) &&
    !has(after, ticket);
  if (!queue.some(removed)) return queue;
  return queue.map((ticket) =>
    removed(ticket) ? { ...ticket, status: 'cancelled' } : ticket,
  );
}

/** The place or part of one unit that a ticket repairs. */
function repairPlace(ticket: IRepairTicket): string {
  const { unitId, kind, location, ammoBinId, componentName } = ticket;
  return JSON.stringify({ unitId, kind, location, ammoBinId, componentName });
}

/** The battles whose tickets repair each place, so a repeat needs no search. */
function battlesByRepair(
  queue: readonly IRepairTicket[],
): ReadonlyMap<string, ReadonlySet<string | null>> {
  const battles = new Map<string, Set<string | null>>();
  for (const ticket of queue) {
    if (ticket.source !== 'combat') continue;
    const place = repairPlace(ticket);
    const known = battles.get(place);
    if (known) known.add(ticket.matchId);
    else battles.set(place, new Set([ticket.matchId]));
  }
  return battles;
}

/** Unrecorded values count as work: only a known repair is a finished one. */
function hasWorkFor(
  ticket: IRepairTicket,
  state: IUnitCombatState,
  maxState: IUnitMaxState,
): boolean {
  const short = (
    current: number | undefined,
    max: number | undefined,
  ): boolean => current == null || max === undefined || current < max;
  switch (ticket.kind) {
    case 'armor':
      return short(
        state.currentArmorPerLocation[ticket.location ?? ''],
        maxState.maxArmorPerLocation[ticket.location ?? ''],
      );
    case 'structure':
      return short(
        state.currentStructurePerLocation[ticket.location ?? ''],
        maxState.maxStructurePerLocation[ticket.location ?? ''],
      );
    case 'ammo':
      return short(
        state.ammoRemaining[ticket.ammoBinId ?? ''],
        maxState.maxAmmoPerBin[ticket.ammoBinId ?? ''],
      );
    case 'component':
      return (
        !ticket.componentName ||
        withLimbReattached(state, ticket) !== state ||
        withoutReplacedComponent(state.destroyedComponents, ticket) !==
          state.destroyedComponents
      );
    case 'heat-recovery':
      return true;
  }
}

function committedKey(ticket: IRepairTicket, field: PointField): string | null {
  switch (field) {
    case 'currentArmorPerLocation':
      return ticket.kind === 'armor' ? (ticket.location ?? null) : null;
    case 'currentStructurePerLocation':
      return ticket.kind === 'structure' ? (ticket.location ?? null) : null;
    case 'ammoRemaining':
      return ticket.kind === 'ammo' ? (ticket.ammoBinId ?? null) : null;
  }
}

function addCommittedPoints(
  state: IUnitCombatState,
  field: PointField,
  maxValues: Readonly<Record<string, number>>,
  committed: readonly IRepairTicket[],
): Readonly<Record<string, number>> {
  const current = state[field];
  let next: Record<string, number> | null = null;
  for (const ticket of committed) {
    const key = committedKey(ticket, field);
    const points = ticket.pointsToRestore ?? 0;
    // The builder treats a missing current value as full, so there is
    // no deficit to offset there.
    if (key === null || points <= 0) continue;
    const held = (next ?? current)[key];
    if (held == null) continue;
    const max = maxValues[key];
    if (max === undefined) continue;
    next ??= { ...current };
    next[key] = Math.min(max, held + points);
  }
  return next ?? current;
}
