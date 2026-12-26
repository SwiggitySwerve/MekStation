/**
 * Compare outstanding tickets with the work the repair owner would issue
 * for this unit today. Several battles can have contributed to one deficit.
 */
import type {
  IRepairTicket,
  RepairTicketKind,
} from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { ratedEngine } from '@/lib/unit-cost/ratedEngine';
import {
  isTrooperLocation,
  trooperLocationName,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import { itemAt } from '@/utils/indexed';

import { reattachesLimb } from '../repair/blownOffLimb';
import {
  buildTicketsFromUnitState,
  estimateRepairHours,
  withoutReplacedComponent,
} from '../repair/repairQueueBuilder';
import { isActiveRepairTicket } from '../repair/repairTicketLifecycle';

export type WorkKind = Exclude<RepairTicketKind, 'heat-recovery'>;

export interface ITarget {
  readonly kind: WorkKind;
  readonly label: string;
  readonly tickets: readonly IRepairTicket[];
  readonly blocked?: string;
}

function key(ticket: IRepairTicket): string {
  return JSON.stringify([
    ticket.kind,
    ticket.location,
    ticket.ammoBinId,
    ticket.componentName,
  ]);
}

/** A platoon or trooper in words; any other location as it is recorded. */
export const placeName = ({ location = '' }: IRepairTicket): string =>
  trooperLocationName(location) ?? location;

function label(ticket: IRepairTicket, kind: WorkKind): string {
  switch (kind) {
    case 'armor':
      return `Armor ${placeName(ticket)}`;
    case 'structure':
      return isTrooperLocation(ticket.location ?? '')
        ? `Replace ${placeName(ticket)}`
        : `Structure ${ticket.location}`;
    case 'component':
      return `${ticket.componentName} ${ticket.location}`;
    case 'ammo':
      return `Reload ${ticket.ammoBinId}`;
  }
}

function validWork(ticket: IRepairTicket, reference: IRepairTicket): boolean {
  const points = ticket.kind === 'component' ? 1 : ticket.pointsToRestore;
  if (!points || !Number.isSafeInteger(points) || points < 1) return false;
  const hours = ticket.remainingHours ?? ticket.expectedHours;
  return (
    ticket.partsRequired.length === reference.partsRequired.length &&
    ticket.partsRequired.every(
      (part) =>
        (part.partId === itemAt(reference.partsRequired, 0).partId ||
          // A ticket from before engines had ratings asks for the plain part.
          (part.partId === reference.componentName &&
            ratedEngine(itemAt(reference.partsRequired, 0).partId) !==
              undefined)) &&
        part.quantity === points &&
        typeof part.matched === 'boolean' &&
        (!part.matched || !!part.matchedFromInventoryId),
    ) &&
    Number.isFinite(hours) &&
    hours > 0 &&
    hours <= ticket.expectedHours &&
    Number.isFinite(ticket.expectedHours) &&
    ticket.expectedHours <= estimateRepairHours(ticket.kind, points)
  );
}

function targetBlocker(
  group: ITarget,
  reference: IRepairTicket | undefined,
  state: IUnitCombatState,
  duplicateIds: ReadonlySet<string>,
): string | undefined {
  const { kind, tickets, label: name } = group;
  if (tickets.some((t) => !t.ticketId || duplicateIds.has(t.ticketId)))
    return 'The repair queue has a missing or duplicate ticket number.';
  // A limb to put back on is a lost location, not a damaged component.
  if (kind === 'component' && !tickets.every(reattachesLimb)) {
    const remaining = tickets.reduce(
      withoutReplacedComponent,
      state.destroyedComponents,
    );
    if (state.destroyedComponents.length - remaining.length !== tickets.length)
      return 'The damaged component slots no longer match these tickets.';
  }
  if (!reference)
    return `No matching damage or ammunition shortage for ${name}.`;
  if (!tickets.every((t) => validWork(t, reference)))
    return `Check the quantities, parts and work hours for ${name}.`;
  if (kind !== 'component') {
    const missing = reference.pointsToRestore!;
    const restores = tickets.reduce((sum, t) => sum + t.pointsToRestore!, 0);
    if (restores > missing)
      return `${name} needs ${missing} points but the tickets cover ${restores}.`;
  }
  return undefined;
}

export function duplicateTicketIds(
  queue: readonly IRepairTicket[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  const duplicates = new Set<string>();
  for (const { ticketId } of queue) {
    if (ids.has(ticketId)) duplicates.add(ticketId);
    ids.add(ticketId);
  }
  return duplicates;
}

export function unitTargets(
  queue: readonly IRepairTicket[],
  unitId: string,
  state: IUnitCombatState,
  max: IUnitMaxState | undefined,
  duplicateIds: ReadonlySet<string>,
  designVerified: boolean,
): ITarget[] {
  const groups = new Map<
    string,
    { kind: WorkKind; label: string; tickets: IRepairTicket[] }
  >();
  for (const ticket of queue) {
    if (
      ticket.unitId !== unitId ||
      !isActiveRepairTicket(ticket) ||
      ticket.kind === 'heat-recovery'
    )
      continue;
    const id = key(ticket);
    const group = groups.get(id) ?? {
      kind: ticket.kind,
      label: label(ticket, ticket.kind),
      tickets: [],
    };
    group.tickets.push(ticket);
    groups.set(id, group);
  }
  if (!groups.size) return [];
  const current =
    max && designVerified && state.unitId === unitId && max.unitId === unitId
      ? buildTicketsFromUnitState({
          state,
          maxState: max,
          matchId: null,
          createdAt: state.lastUpdated ?? '',
        })
      : [];
  const reference = new Map(current.map((t) => [key(t), t]));
  const targets = [...groups].map(([id, group]): ITarget => {
    const blocked = !max
      ? `No recorded maximum for ${group.label}`
      : !designVerified || state.unitId !== unitId || max.unitId !== unitId
        ? 'The saved limits do not match a verified assigned design.'
        : targetBlocker(group, reference.get(id), state, duplicateIds);
    return blocked ? { ...group, blocked } : group;
  });
  return [
    ...targets.filter((t) => t.kind !== 'ammo'),
    ...targets.filter((t) => t.kind === 'ammo'),
  ];
}
