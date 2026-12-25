/**
 * Repair Bay
 *
 * The repair-ticket queue (CP2a — `add-campaign-bay-ui`, design D3).
 * Renders `ICampaignInventory.repairBay` as one collapsible row per unit; each ticket
 * shows its kind, location, expected hours, parts-ready flag, and status.
 *
 * The one mutation is priority reorder — the player moves a ticket up or
 * down within its unit group, which writes a `priority` ordinal onto the
 * campaign's `repairQueue` tickets via `reorderRepairTicketPriority`. The
 * displayed `expectedHours` and `partsReady` are read-only projections.
 *
 * @module components/campaign/bays/RepairBay
 */

import Link from 'next/link';
import React from 'react';

import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import {
  repairStatusDisplayLabel,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import {
  Badge,
  buttonClasses,
  Disclosure,
  EmptyState,
  IconButton,
} from '@/components/ui';
import { groupRepairBayByUnit } from '@/lib/campaign/bays/campaignBaySelectors';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import { plural } from '@/utils/formatting/plural';

const STATUS_VARIANT = {
  done: 'emerald',
  'in-progress': 'blue',
  'parts-needed': 'red',
  queued: 'slate',
} as const;

// =============================================================================
// Ticket Row
// =============================================================================

interface RepairTicketRowProps {
  /** The repair-bay line item. */
  readonly ticket: IRepairBayItem;
  /** True when the campaign's stores can fill this ticket's parts. */
  readonly inStores: boolean;
  /** True when this is the first ticket in its unit group. */
  readonly isFirst: boolean;
  /** True when this is the last ticket in its unit group. */
  readonly isLast: boolean;
  /** Move this ticket one step earlier in its unit's repair order. */
  readonly onMoveUp: () => void;
  /** Move this ticket one step later in its unit's repair order. */
  readonly onMoveDown: () => void;
}

/**
 * One repair ticket. The kind / location / expected-hours / parts-ready
 * fields are read-only projections. A ticket the stores can fill says so and
 * shows as queued rather than parts-needed, without changing what is saved.
 * The up/down controls are the only mutation (priority reorder, design D3).
 */
function RepairTicketRow({
  ticket,
  inStores,
  isFirst,
  isLast,
  onMoveUp,
  onMoveDown,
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
        : 'Parts Needed';
  // The badge already says it: one "Parts Needed" per row is enough.
  const badgeSaysParts =
    status === 'parts-needed' && !ticket.partsReady && !ticket.needsNoParts;
  const partsTestId = `repair-ticket-parts-${ticket.ticketId}`;

  return (
    <CampaignRow
      level={4}
      data-testid={`repair-ticket-${ticket.ticketId}`}
      title={repairWorkLabel(ticket)}
      facts={
        <>
          {ticket.componentName && <span>{ticket.componentName}</span>}
          {ticket.replacements !== undefined && (
            <span>{plural(ticket.replacements, 'trooper')}</span>
          )}
          {ticket.location && (
            <CampaignFact icon="location" word="Location">
              {unitLocationDisplayLabel(ticket.location)}
            </CampaignFact>
          )}
          <CampaignFact
            icon="clock"
            word="Time"
            data-testid={`repair-ticket-hours-${ticket.ticketId}`}
          >
            {formatTechHours(ticket.expectedHours)}h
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
        </>
      }
      actions={
        <>
          <Badge
            variant={STATUS_VARIANT[status]}
            data-testid={badgeSaysParts ? partsTestId : undefined}
          >
            {repairStatusDisplayLabel(status === 'done' ? 'completed' : status)}
          </Badge>
          {/* Priority reorder controls — the only mutation (design D3). One
              ticket alone has no order to change. */}
          {!(isFirst && isLast) && (
            <>
              <HostOnly>
                <IconButton
                  icon="arrow-up"
                  iconSize="inline"
                  label="Raise Repair Priority"
                  onClick={onMoveUp}
                  disabled={isFirst}
                  className="disabled:opacity-30"
                  data-testid={`repair-ticket-up-${ticket.ticketId}`}
                />
                <IconButton
                  icon="arrow-down"
                  iconSize="inline"
                  label="Lower Repair Priority"
                  onClick={onMoveDown}
                  disabled={isLast}
                  className="disabled:opacity-30"
                  data-testid={`repair-ticket-down-${ticket.ticketId}`}
                />
              </HostOnly>
            </>
          )}
        </>
      }
    />
  );
}

// =============================================================================
// Unit Group
// =============================================================================

interface RepairUnitGroupProps {
  /** The unit this group belongs to. */
  readonly unitId: string;
  /** The unit's name, while the unit is on the roster. */
  readonly unitName?: string;
  /** The tickets for this unit, in current work order. */
  readonly tickets: readonly IRepairBayItem[];
  /** Ids of the tickets the campaign's stores can fill. */
  readonly inStores?: ReadonlySet<string>;
  /** Hours still to work, by ticket id, for tickets already started. */
  readonly hoursLeft?: ReadonlyMap<string, number>;
  /** True to show the tickets without the player opening the row. */
  readonly open: boolean;
  /**
   * Reorder callback — receives the full post-move ticket-id order for
   * this unit group.
   */
  readonly onReorder: (orderedTicketIds: readonly string[]) => void;
}

/**
 * One unit's repair tickets under a row that opens and closes. The row sums
 * up the tickets, their hours and how many lack parts. Reorder swaps adjacent tickets and
 * hands the full new order up to the page, which persists it.
 */
function RepairUnitGroup({
  unitId,
  unitName,
  tickets,
  inStores,
  hoursLeft,
  open,
  onReorder,
}: RepairUnitGroupProps): React.ReactElement {
  const hours = tickets.reduce(
    (sum, t) => sum + (hoursLeft?.get(t.ticketId) ?? t.expectedHours),
    0,
  );
  const waiting = tickets.filter(
    (t) => !t.partsReady && !inStores?.has(t.ticketId),
  ).length;

  /** Swap the tickets at `index` and `index + delta`, then persist. */
  const move = (index: number, delta: number): void => {
    const target = index + delta;
    if (target < 0 || target >= tickets.length) return;
    const next = [...tickets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onReorder(next.map((t) => t.ticketId));
  };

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
            {formatTechHours(hours)}h left
          </span>
          {waiting > 0 && (
            <span className="text-xs font-normal text-amber-400">
              {waiting} waiting for parts
            </span>
          )}
        </span>
      }
    >
      <ul className="space-y-2">
        {tickets.map((ticket, index) => (
          <RepairTicketRow
            key={ticket.ticketId}
            ticket={ticket}
            inStores={inStores?.has(ticket.ticketId) ?? false}
            isFirst={index === 0}
            isLast={index === tickets.length - 1}
            onMoveUp={() => move(index, -1)}
            onMoveDown={() => move(index, 1)}
          />
        ))}
      </ul>
    </Disclosure>
  );
}

// =============================================================================
// Repair Bay
// =============================================================================

export interface RepairBayProps {
  /** The repair-bay line items from the campaign inventory. */
  readonly repairBay: readonly IRepairBayItem[];
  /** The campaign's roster, for each unit's name. */
  readonly units: readonly Pick<IRosterUnitProjection, 'unitId' | 'unitName'>[];
  /** Ids of the tickets the campaign's stores can fill. */
  readonly inStores?: ReadonlySet<string>;
  /** Hours still to work, by ticket id, for tickets already started. */
  readonly hoursLeft?: ReadonlyMap<string, number>;
  /**
   * Persist a reorder — receives the new ticket-id order for one unit
   * group. The page wires this to `reorderRepairTicketPriority`.
   */
  readonly onReorder: (orderedTicketIds: readonly string[]) => void;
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
 * are no tickets (design D7 — empty, not error).
 */
export function RepairBay({
  repairBay,
  units,
  inStores,
  hoursLeft,
  onReorder,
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
          unitName={units.find((unit) => unit.unitId === unitId)?.unitName}
          tickets={grouped.get(unitId) ?? []}
          inStores={inStores}
          hoursLeft={hoursLeft}
          open={unitIds.length === 1 || unitId === focusUnitId}
          onReorder={onReorder}
        />
      ))}
    </div>
  );
}
