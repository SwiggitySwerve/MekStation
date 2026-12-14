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
 * @spec openspec/specs/repair-maintenance/spec.md
 */

import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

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
    destroyedComponents: removeCommittedComponents(
      state.destroyedComponents,
      committed,
    ),
  };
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
    if (key === null || points <= 0 || current[key] == null) continue;
    const max = maxValues[key];
    if (max === undefined) continue;
    next ??= { ...current };
    next[key] = Math.min(max, next[key] + points);
  }
  return next ?? current;
}

function removeCommittedComponents(
  destroyed: readonly IDestroyedComponent[],
  committed: readonly IRepairTicket[],
): readonly IDestroyedComponent[] {
  const pending = new Map<string, number>();
  for (const ticket of committed) {
    if (ticket.kind !== 'component' || !ticket.componentName) continue;
    const key = componentKey(ticket.location ?? '', ticket.componentName);
    pending.set(key, (pending.get(key) ?? 0) + 1);
  }
  if (pending.size === 0) return destroyed;
  return destroyed.filter((component) => {
    const key = componentKey(component.location, component.name);
    const remaining = pending.get(key) ?? 0;
    if (remaining === 0) return true;
    pending.set(key, remaining - 1);
    return false;
  });
}

function componentKey(location: string, name: string): string {
  return `${location}\u0000${name}`;
}
