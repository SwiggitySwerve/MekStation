/**
 * Repair Bay
 *
 * The repair-ticket queue.
 * Renders `ICampaignInventory.repairBay` as one collapsible row per unit, its
 * tickets under the location they repair; each ticket is called by the part it
 * replaces and shows its hours and status.
 *
 * The player moves a ticket within its location, or a whole location, which
 * writes a `priority` ordinal onto the campaign's `repairQueue` tickets, and
 * orders all the parts a unit lacks at once. The displayed `expectedHours` and
 * `partsReady` are read-only projections.
 */

import Link from 'next/link';
import React, { useEffect, useRef } from 'react';

import type { IUnitPartsOrder } from '@/lib/campaign/acquisition/unitPartsOrder';
import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { PlanetHours } from '@/components/campaign/bays/PlanetHours';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import {
  repairStatusDisplayLabel,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { OrderPrice } from '@/components/campaign/command/OrderPrice';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import {
  Badge,
  Button,
  buttonClasses,
  Disclosure,
  EmptyState,
  IconButton,
  Notice,
} from '@/components/ui';
import { groupRepairBayByUnit } from '@/lib/campaign/bays/campaignBaySelectors';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import { plural } from '@/utils/formatting/plural';

/** The unit's tickets by location, each location where its first ticket stands. */
function byLocation(
  tickets: readonly IRepairBayItem[],
): readonly (readonly [string, readonly IRepairBayItem[]])[] {
  const places = new Map<string, IRepairBayItem[]>();
  for (const ticket of tickets) {
    const place = ticket.location ?? '';
    const known = places.get(place);
    if (known) known.push(ticket);
    else places.set(place, [ticket]);
  }
  return Array.from(places);
}

/** `list` with the entries at `index` and `index + step` swapped. */
function swapped<T>(list: readonly T[], index: number, step: number): T[] {
  const next = [...list];
  [next[index], next[index + step]] = [next[index + step], next[index]];
  return next;
}

const STATUS_VARIANT = {
  done: 'emerald',
  'in-progress': 'blue',
  'parts-needed': 'red',
  queued: 'slate',
} as const;

/** Up and down in the repair order; nothing where there is no order to change. */
function OrderArrows({
  what,
  isFirst,
  isLast,
  onMove,
  testId,
}: {
  readonly what: string;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly onMove: (step: -1 | 1) => void;
  readonly testId: (way: 'up' | 'down') => string;
}): React.ReactElement | null {
  if (isFirst && isLast) return null;
  return (
    <HostOnly>
      <IconButton
        icon="arrow-up"
        iconSize="inline"
        label={`Raise ${what} Priority`}
        onClick={() => onMove(-1)}
        disabled={isFirst}
        className="disabled:opacity-30"
        data-testid={testId('up')}
      />
      <IconButton
        icon="arrow-down"
        iconSize="inline"
        label={`Lower ${what} Priority`}
        onClick={() => onMove(1)}
        disabled={isLast}
        className="disabled:opacity-30"
        data-testid={testId('down')}
      />
    </HostOnly>
  );
}

/** A move in the repair order that changed nothing. */
export interface IRefusedMove {
  /** Where it was pressed: a ticket's id, or `placeKey` for a whole location. */
  readonly at: string;
  readonly reason: string;
}

/** Two units can both have a location of this name. */
const placeKey = (unitId: string, place: string): string =>
  `${unitId}/${place}`;

/**
 * Why a move changed nothing, under the arrows that were pressed. Each refused
 * press scrolls it into view, as the last row can stand at the screen's edge.
 */
function MoveRefusal({
  move,
}: {
  readonly move: IRefusedMove;
}): React.ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [move]);
  return (
    <div ref={box} className="scroll-my-2">
      <Notice>{move.reason}</Notice>
    </div>
  );
}

/** The open tickets whose parts are on order, each with its arrival if known. */
type OnOrder = ReadonlyMap<string, string | undefined>;

const arrivalDay = (iso: string): string => formatCampaignDate(new Date(iso));

interface RepairTicketRowProps {
  /** The repair-bay line item. */
  readonly ticket: IRepairBayItem;
  /** An hour of the work takes this many of a shift on this world. */
  readonly timeFactor: number;
  readonly onOrder?: OnOrder;
  /** True when the campaign's stores can fill this ticket's parts. */
  readonly inStores: boolean;
  /** True when this is the first ticket of its location. */
  readonly isFirst: boolean;
  /** True when this is the last ticket of its location. */
  readonly isLast: boolean;
  /** Move this ticket one step earlier (-1) or later (1) in its location. */
  readonly onMove: (step: -1 | 1) => void;
}

/**
 * One repair ticket, called by the part it replaces or else its kind of work;
 * its location stands above it. A ticket the stores can fill says so and
 * shows as queued rather than parts-needed, and one whose parts are on their
 * way says when they arrive, without changing what is saved.
 */
function RepairTicketRow({
  ticket,
  timeFactor,
  onOrder,
  inStores,
  isFirst,
  isLast,
  onMove,
}: RepairTicketRowProps): React.ReactElement {
  const fromStores = !ticket.partsReady && inStores;
  const status =
    fromStores && ticket.status === 'parts-needed' ? 'queued' : ticket.status;
  const partsText = fromStores
    ? status === 'in-progress'
      ? 'Parts in stores'
      : 'Parts in stores, fitted when work starts'
    : ticket.needsNoParts
      ? 'No Parts Needed'
      : ticket.partsReady
        ? 'Parts Ready'
        : onOrder?.has(ticket.ticketId)
          ? 'On Order'
          : 'Parts Needed';
  const arrives = onOrder?.get(ticket.ticketId);
  // The badge already says it: once per row is enough.
  const badgeSaysParts =
    status === 'parts-needed' && !ticket.partsReady && !ticket.needsNoParts;
  const partsTestId = `repair-ticket-parts-${ticket.ticketId}`;

  return (
    <CampaignRow
      level={5}
      inline
      data-testid={`repair-ticket-${ticket.ticketId}`}
      title={ticket.componentName ?? repairWorkLabel(ticket)}
      facts={
        <>
          {ticket.replacements !== undefined && (
            <span>{plural(ticket.replacements, 'trooper')}</span>
          )}
          <CampaignFact
            icon="clock"
            word="Time"
            data-testid={`repair-ticket-hours-${ticket.ticketId}`}
          >
            <PlanetHours hours={ticket.expectedHours} factor={timeFactor} />
          </CampaignFact>
          {!badgeSaysParts && (
            <span
              className={
                ticket.partsReady || fromStores
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }
              data-testid={partsTestId}
            >
              {partsText}
            </span>
          )}
          {partsText === 'On Order' && (
            <span className="text-amber-400">
              {arrives
                ? `Arrives ${arrivalDay(arrives)}`
                : 'No Arrival Date Yet'}
            </span>
          )}
        </>
      }
      actions={
        <>
          <Badge
            variant={
              badgeSaysParts && partsText === 'On Order'
                ? 'amber'
                : STATUS_VARIANT[status]
            }
            data-testid={badgeSaysParts ? partsTestId : undefined}
          >
            {badgeSaysParts
              ? partsText
              : repairStatusDisplayLabel(
                  status === 'done' ? 'completed' : status,
                )}
          </Badge>
          <span className="flex">
            <OrderArrows
              what="Repair"
              isFirst={isFirst}
              isLast={isLast}
              onMove={onMove}
              testId={(way) => `repair-ticket-${way}-${ticket.ticketId}`}
            />
          </span>
        </>
      }
    />
  );
}

interface RepairUnitGroupProps {
  /** The unit this group belongs to. */
  readonly unitId: string;
  /** An hour of work on the unit takes this many of a shift on this world. */
  readonly timeFactor: number;
  /** The unit's name, while the unit is on the roster. */
  readonly unitName?: string;
  /** The tickets for this unit, in current work order. */
  readonly tickets: readonly IRepairBayItem[];
  /** Ids of the tickets the campaign's stores can fill. */
  readonly inStores?: ReadonlySet<string>;
  readonly onOrder?: OnOrder;
  /** Hours still to work, by ticket id, for tickets already started. */
  readonly hoursLeft?: ReadonlyMap<string, number>;
  /** The parts the unit lacks, to order together. */
  readonly order?: IUnitPartsOrder;
  readonly funds: number;
  readonly onOrderParts: () => void;
  /** True while an order is being saved. */
  readonly isOrdering: boolean;
  /** True to show the tickets without the player opening the row. */
  readonly open: boolean;
  /**
   * Reorder callback — receives the full post-move ticket-id order for
   * this unit group, and where the move was pressed.
   */
  readonly onReorder: RepairBayProps['onReorder'];
  readonly refusedMove?: IRefusedMove | null;
}

/**
 * One unit's repair tickets under a row that opens and closes. The row sums
 * up the tickets, their hours, how many lack parts and what is on its way. Reorder swaps adjacent
 * tickets of a location, or adjacent locations, and hands the full new order
 * up to the page, which persists it.
 */
function RepairUnitGroup({
  unitId,
  timeFactor,
  unitName,
  tickets,
  inStores,
  onOrder,
  hoursLeft,
  order,
  funds,
  onOrderParts,
  isOrdering,
  open,
  onReorder,
  refusedMove,
}: RepairUnitGroupProps): React.ReactElement {
  const hours = tickets.reduce(
    (sum, t) => sum + (hoursLeft?.get(t.ticketId) ?? t.expectedHours),
    0,
  );
  const waiting = tickets.filter(
    (t) => !t.partsReady && !inStores?.has(t.ticketId),
  );
  const ordered = waiting.filter((t) => onOrder?.has(t.ticketId));
  const missing = waiting.length - ordered.length;
  const [next] = ordered
    .flatMap((t) => onOrder?.get(t.ticketId) ?? [])
    .toSorted();

  const places = byLocation(tickets);
  const save = (next: typeof places, pressedAt: string): void =>
    onReorder(
      next.flatMap(([, list]) => list.map((t) => t.ticketId)),
      pressedAt,
    );
  const priceId = `repair-order-price-${unitId}`;

  return (
    <Disclosure
      // Left unset when closed, so the browser keeps what the player opened.
      open={open || undefined}
      data-testid={`repair-unit-group-${unitId}`}
      title={
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h3 className="text-text-theme-primary text-sm font-semibold">
            {unitName ?? 'Unit no longer on the roster'}
          </h3>
          <span className="text-text-theme-muted text-xs font-normal">
            {plural(tickets.length, 'ticket')}
          </span>
          <span className="text-text-theme-muted text-xs font-normal">
            <PlanetHours hours={hours} factor={timeFactor} left />
          </span>
          {missing > 0 && (
            <span className="text-xs font-normal text-red-400">
              {missing} without parts
            </span>
          )}
          {ordered.length > 0 && (
            <span className="text-xs font-normal text-amber-400">
              {ordered.length} on order{next && `, next ${arrivalDay(next)}`}
            </span>
          )}
        </span>
      }
    >
      {order && order.parts.length > 0 && (
        <HostOnly>
          <div className="mb-3 flex flex-wrap items-center justify-end gap-3">
            <OrderPrice
              price={order.price}
              employerShare={order.employerShare}
              funds={funds}
              testId={priceId}
            />
            <Button
              variant="primary"
              disabled={order.price > funds || isOrdering}
              aria-describedby={priceId}
              onClick={onOrderParts}
              data-testid={`repair-order-parts-${unitId}`}
            >
              Order Missing Parts
            </Button>
          </div>
        </HostOnly>
      )}
      {order && order.barred.length > 0 && (
        <p className="text-text-theme-secondary mb-3 text-sm">
          Cannot be ordered in this campaign: {order.barred.join(', ')}.
        </p>
      )}
      <div className="space-y-4">
        {places.map(([place, list], at) => (
          <section key={place} data-testid={`repair-location-${place}`}>
            {place && (
              <div className="mb-1 flex flex-wrap items-center gap-x-3">
                <h4 className="text-text-theme-primary text-sm font-semibold">
                  {unitLocationDisplayLabel(place)}
                </h4>
                <span className="text-text-theme-muted text-xs">
                  {plural(list.length, 'ticket')}
                </span>
                <OrderArrows
                  what={unitLocationDisplayLabel(place)}
                  isFirst={at === 0}
                  isLast={at === places.length - 1}
                  onMove={(step) =>
                    save(swapped(places, at, step), placeKey(unitId, place))
                  }
                  testId={(way) => `repair-location-${way}-${place}`}
                />
              </div>
            )}
            {refusedMove?.at === placeKey(unitId, place) && (
              <div className="mb-2">
                <MoveRefusal move={refusedMove} />
              </div>
            )}
            <ul className="space-y-2">
              {list.map((ticket, index) => (
                <React.Fragment key={ticket.ticketId}>
                  <RepairTicketRow
                    ticket={ticket}
                    timeFactor={timeFactor}
                    onOrder={onOrder}
                    inStores={inStores?.has(ticket.ticketId) ?? false}
                    isFirst={index === 0}
                    isLast={index === list.length - 1}
                    onMove={(step) =>
                      save(
                        places.map((one) =>
                          one[0] === place
                            ? [place, swapped(list, index, step)]
                            : one,
                        ),
                        ticket.ticketId,
                      )
                    }
                  />
                  {refusedMove?.at === ticket.ticketId && (
                    <li>
                      <MoveRefusal move={refusedMove} />
                    </li>
                  )}
                </React.Fragment>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Disclosure>
  );
}

export interface RepairBayProps {
  /** The repair-bay line items from the campaign inventory. */
  readonly repairBay: readonly IRepairBayItem[];
  /** The campaign's roster, for each unit's name. */
  readonly units: readonly Pick<IRosterUnitProjection, 'unitId' | 'unitName'>[];
  /** How many hours of a shift one hour of work takes; 1 when not given. */
  readonly timeFactorOf?: (unitId: string) => number;
  /** Ids of the tickets the campaign's stores can fill. */
  readonly inStores?: ReadonlySet<string>;
  readonly onOrder?: OnOrder;
  /** Hours still to work, by ticket id, for tickets already started. */
  readonly hoursLeft?: ReadonlyMap<string, number>;
  /** The parts a unit lacks. Without it nothing can be ordered here. */
  readonly orderFor?: (unitId: string) => IUnitPartsOrder;
  /** Order them; the page saves and reports. */
  readonly onOrderParts?: (unitId: string) => void;
  readonly isOrdering?: boolean;
  /** C-bills the campaign can spend. */
  readonly funds?: number;
  /**
   * Persist a reorder — receives the new ticket-id order for one unit
   * group, and where the move was pressed. The page wires this to
   * `reorderRepairTicketPriority`.
   */
  readonly onReorder: (
    orderedTicketIds: readonly string[],
    pressedAt: string,
  ) => void;
  /** The last move, if it was refused: its reason stands where it was pressed. */
  readonly refusedMove?: IRefusedMove | null;
  /**
   * Optional unit id to highlight first — set when the player drilled
   * in from the Mech Bay (`?unit=` query param).
   */
  readonly focusUnitId?: string;
  /** Campaign id, for the ways to the missions and to the parts orders. */
  readonly campaignId?: string;
}

/**
 * The Repair Bay page body — the ticket queue grouped by unit, with a
 * per-ticket priority-reorder action. Renders an empty state when there
 * are no tickets.
 */
export function RepairBay({
  repairBay,
  units,
  timeFactorOf,
  inStores,
  onOrder,
  hoursLeft,
  orderFor,
  onOrderParts,
  isOrdering = false,
  funds = 0,
  onReorder,
  refusedMove,
  focusUnitId,
  campaignId,
}: RepairBayProps): React.ReactElement {
  if (repairBay.length === 0) {
    return (
      <EmptyState
        title="No Repair Tickets"
        message="Repair tickets appear here on the day after a battle damages a unit."
        action={
          campaignId && (
            <Link
              prefetch={false}
              href={`/gameplay/campaigns/${campaignId}/missions`}
              className={buttonClasses('secondary')}
            >
              Go to Missions
            </Link>
          )
        }
        data-testid="bay-empty"
      />
    );
  }

  const grouped = groupRepairBayByUnit(repairBay);
  // Order unit groups: the focused unit (from a Mech Bay drill-down)
  // first, then the rest in insertion order.
  const unitIds = Array.from(grouped.keys()).sort((a, b) => {
    if (a === focusUnitId) return -1;
    if (b === focusUnitId) return 1;
    return 0;
  });

  const lacksParts = repairBay.some(
    (t) => t.status !== 'done' && !t.partsReady && !inStores?.has(t.ticketId),
  );

  return (
    <div className="space-y-2" data-testid="repair-bay-queue">
      <HostOnly to="change the repair order" />
      {campaignId && lacksParts && (
        <Link
          prefetch={false}
          href={`/gameplay/campaigns/${campaignId}/acquisitions`}
          className={buttonClasses('secondary')}
        >
          Order Parts
        </Link>
      )}
      {unitIds.map((unitId) => (
        <RepairUnitGroup
          key={unitId}
          unitId={unitId}
          timeFactor={timeFactorOf?.(unitId) ?? 1}
          unitName={units.find((unit) => unit.unitId === unitId)?.unitName}
          tickets={grouped.get(unitId) ?? []}
          inStores={inStores}
          onOrder={onOrder}
          hoursLeft={hoursLeft}
          order={orderFor?.(unitId)}
          funds={funds}
          onOrderParts={() => onOrderParts?.(unitId)}
          isOrdering={isOrdering}
          open={unitIds.length === 1 || unitId === focusUnitId}
          onReorder={onReorder}
          refusedMove={refusedMove}
        />
      ))}
    </div>
  );
}
