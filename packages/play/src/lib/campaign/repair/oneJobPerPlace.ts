/**
 * One repair job for each place of a unit, done as far as the parts in stores
 * go. Rules: repair/RULES.md, "One job for each place".
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IRepairPartRequirement,
  IRepairTicket,
} from '@/types/campaign/RepairTicket';

import { partIdFor } from '../partIdentity';
import { takeFromCounts } from '../partsInventory';
import { spareFor } from './locationParts';
import { estimateRepairHours } from './repairQueueBuilder';
import { inWorkOrder, isActiveRepairTicket } from './repairTicketLifecycle';

const hoursLeft = ({ remainingHours, expectedHours }: IRepairTicket): number =>
  remainingHours ?? expectedHours;

const hoursWorked = (ticket: IRepairTicket): number =>
  Math.max(0, ticket.expectedHours - hoursLeft(ticket));

/** Tenths of an hour added up can miss the estimate by a rounding error. */
function rounded(
  hours: number,
  { kind }: IRepairTicket,
  points: number,
): number {
  const estimate = estimateRepairHours(kind, points);
  return Math.abs(hours - estimate) < 1e-6 ? estimate : hours;
}

/** The hours for `points` of this ticket's work: one load of a bin takes the
 * same time however many rounds it holds. */
function hoursFor(ticket: IRepairTicket, points: number): number {
  const { kind, expectedHours, pointsToRestore = points } = ticket;
  return kind === 'ammo'
    ? expectedHours
    : rounded((expectedHours * points) / pointsToRestore, ticket, points);
}

/**
 * The place a ticket restores points in; undefined for any other work and for a
 * ticket that has parts reserved for it.
 */
function placeOf(ticket: IRepairTicket): string | undefined {
  const { unitId, kind, location, ammoBinId, pointsToRestore } = ticket;
  const place = kind === 'ammo' ? ammoBinId : location;
  const reserved = ticket.partsRequired.some(({ matched }) => matched);
  return kind !== 'component' &&
    place &&
    (pointsToRestore ?? 0) > 0 &&
    !reserved
    ? JSON.stringify([unitId, kind, place])
    : undefined;
}

/** The parts of several tickets, each part listed once and `most` in all. */
function partsOf(
  tickets: readonly IRepairTicket[],
  most: number,
): readonly IRepairPartRequirement[] {
  const parts = new Map<string, IRepairPartRequirement>();
  let left = most;
  for (const part of tickets.flatMap(({ partsRequired }) => partsRequired)) {
    const quantity = Math.min(part.quantity, left);
    if (quantity <= 0) continue;
    left -= quantity;
    const id = partIdFor(part.partId);
    const known = parts.get(id);
    parts.set(id, {
      ...part,
      ...known,
      quantity: quantity + (known?.quantity ?? 0),
    });
  }
  return Array.from(parts.values());
}

/** The points the unit really lacks there; undefined when that is not known. */
function pointsLacking(
  { unitId, kind, location = '', ammoBinId = '' }: IRepairTicket,
  { unitCombatStates, unitMaxStates }: ICampaign,
): number | undefined {
  const state = unitCombatStates[unitId];
  const limits = unitMaxStates?.[unitId];
  if (!state || !limits) return undefined;
  const [most, now] =
    kind === 'armor'
      ? [
          limits.maxArmorPerLocation[location],
          state.currentArmorPerLocation[location],
        ]
      : kind === 'structure'
        ? [
            limits.maxStructurePerLocation[location],
            state.currentStructurePerLocation[location],
          ]
        : [limits.maxAmmoPerBin[ammoBinId], state.ammoRemaining[ammoBinId]];
  return most === undefined || now === undefined || now >= most
    ? undefined
    : most - now;
}

/**
 * The job that does the work of all `tickets`, which are in work order. It is
 * the first one already begun, or else the first. Hours worked on any of them
 * count. Older saves can ask for more than the damage; where there is any, the job
 * does not.
 */
function joined(
  tickets: readonly [IRepairTicket, ...IRepairTicket[]],
  campaign: ICampaign,
): IRepairTicket {
  const begun = tickets.find(
    (ticket) => ticket.status === 'in-progress' || hoursWorked(ticket) > 0,
  );
  const { remainingHours: _, ...kept } = begun ?? tickets[0];
  const { unitId, kind, location = '' } = kept;
  const total = (of: (ticket: IRepairTicket) => number) =>
    tickets.reduce((sum, ticket) => sum + of(ticket), 0);
  const asked = total(({ pointsToRestore }) => pointsToRestore ?? 0);
  const points = Math.min(asked, pointsLacking(kept, campaign) ?? asked);
  const expectedHours =
    kind === 'ammo'
      ? Math.max(...tickets.map((ticket) => ticket.expectedHours))
      : rounded(
          (total((ticket) => ticket.expectedHours) * points) / asked,
          kept,
          points,
        );
  const worked = total(hoursWorked);
  const limits = campaign.unitMaxStates?.[unitId];
  const left =
    campaign.unitCombatStates[unitId]?.currentStructurePerLocation[location];
  // Only a location that is gone is replaced whole.
  const spare =
    kind === 'structure' && limits && left !== undefined && left <= 0
      ? spareFor('frame', limits, location)
      : {};
  const priorities = tickets.flatMap(({ priority }) => priority ?? []);
  return {
    ...kept,
    pointsToRestore: points,
    expectedHours,
    ...(worked > 0 && { remainingHours: Math.max(0, expectedHours - worked) }),
    partsRequired: partsOf(tickets, points).map((part) => ({
      ...spare,
      ...part,
    })),
    ...(priorities.length > 0 && { priority: Math.min(...priorities) }),
  };
}

interface IJoinedQueue {
  readonly queue: readonly IRepairTicket[];
  /**
   * For each unit with jobs from before `day` that were joined: how many there
   * were, and how many are left of them.
   */
  readonly units: ReadonlyMap<
    string,
    { readonly before: number; readonly after: number }
  >;
}

/**
 * The queue with one open job for each location's armor, each location's
 * structure and each ammunition bin. Maintenance and battles add a job for new
 * damage only, so the points add up. The jobs taken over are cancelled and stay
 * until they are pruned: a battle's queue is rebuilt from the ids it finds.
 * Returns the same queue when there is nothing to join.
 */
export function withOneJobPerPlace(
  queue: readonly IRepairTicket[],
  campaign: ICampaign,
  day: Date,
): IJoinedQueue {
  const places = new Map<string, [IRepairTicket, ...IRepairTicket[]]>();
  for (const ticket of inWorkOrder(queue.filter(isActiveRepairTicket))) {
    const place = placeOf(ticket);
    if (!place) continue;
    const known = places.get(place);
    if (known) known.push(ticket);
    else places.set(place, [ticket]);
  }
  const changed = new Map<IRepairTicket, IRepairTicket | undefined>();
  const units = new Map<string, { before: number; after: number }>();
  const today = day.toISOString().slice(0, 10);
  for (const tickets of Array.from(places.values())) {
    if (tickets.length < 2) continue;
    const job = joined(tickets, campaign);
    let placed = false;
    for (const ticket of tickets) {
      const isJob = ticket.ticketId === job.ticketId;
      // Two tickets of one id would be taken for each other later on.
      if (isJob) changed.set(ticket, placed ? undefined : job);
      else changed.set(ticket, { ...ticket, status: 'cancelled' });
      placed ||= isJob;
    }
    const older = tickets.filter(
      ({ createdAt }) => createdAt.slice(0, 10) < today,
    ).length;
    if (older < 2) continue;
    const { before, after } = units.get(job.unitId) ?? { before: 0, after: 0 };
    units.set(job.unitId, { before: before + older, after: after + 1 });
  }
  return {
    queue: changed.size
      ? queue.flatMap((ticket) =>
          changed.has(ticket) ? (changed.get(ticket) ?? []) : ticket,
        )
      : queue,
    units,
  };
}

/**
 * The part of an armor or reload job that stores can do now, when they hold
 * too little for all of it. MekHQ e7adc2c6f restores as many points and loads
 * as many rounds as there are (Armor.java:365, AmmoBin.java:435-461) and refuses
 * only when there are none (Armor.java:545, AmmoBin.java:784-800). Structure
 * and parts are one job each and wait for everything they need.
 */
export function jobInStock(
  ticket: IRepairTicket,
  stock: ReadonlyMap<string, number>,
  compatibleAmmo: boolean,
): IRepairTicket | undefined {
  const { kind, partsRequired, pointsToRestore: points = 0 } = ticket;
  const [part, ...others] = partsRequired;
  if (
    (kind !== 'armor' && kind !== 'ammo') ||
    !part ||
    others.length > 0 ||
    part.matched ||
    part.quantity !== points
  )
    return undefined;
  const held =
    points -
    takeFromCounts(
      new Map(stock),
      partIdFor(part.partId),
      points,
      compatibleAmmo,
    );
  if (held <= 0) return undefined;
  const expectedHours = hoursFor(ticket, held);
  return {
    ...ticket,
    pointsToRestore: held,
    expectedHours,
    remainingHours: Math.max(0, expectedHours - hoursWorked(ticket)),
    partsRequired: [{ ...part, quantity: held }],
  };
}

/** What is left of a job once `done`, a part of it (`jobInStock`), is done. */
export function jobWithout(
  ticket: IRepairTicket,
  done: IRepairTicket,
): IRepairTicket {
  const { remainingHours: _, ...job } = ticket;
  const points = (ticket.pointsToRestore ?? 0) - (done.pointsToRestore ?? 0);
  const expectedHours = hoursFor(ticket, points);
  // Stores can hold less than on the day the work began.
  const over = hoursWorked(ticket) - done.expectedHours;
  return {
    ...job,
    pointsToRestore: points,
    expectedHours,
    ...(over > 1e-6 && { remainingHours: Math.max(0, expectedHours - over) }),
    partsRequired: job.partsRequired.map((part) => ({
      ...part,
      quantity: points,
    })),
    status: 'parts-needed',
  };
}
