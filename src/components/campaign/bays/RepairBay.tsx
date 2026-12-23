/**
 * Repair Bay
 *
 * The repair-ticket queue (CP2a — `add-campaign-bay-ui`, design D3).
 * Renders `ICampaignInventory.repairBay` grouped by unit; each ticket
 * shows its kind, location, expected hours, parts-ready flag, and status.
 *
 * The one mutation is priority reorder — the player moves a ticket up or
 * down within its unit group, which writes a `priority` ordinal onto the
 * campaign's `repairQueue` tickets via `reorderRepairTicketPriority`. The
 * displayed `expectedHours` and `partsReady` are read-only projections.
 *
 * @spec openspec/changes/add-campaign-bay-ui/specs/campaign-bay-ui/spec.md
 * @module components/campaign/bays/RepairBay
 */

import React from 'react';

import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  repairKindDisplayLabel,
  repairStatusDisplayLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { Badge, Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import { groupRepairBayByUnit } from '@/stores/campaign/campaignBaySelectors';

import { BayEmpty } from './BayStates';

// =============================================================================
// Ticket Status / Kind Badges
// =============================================================================

/** Map a repair-ticket status onto a `Badge` colour. */
function statusClasses(status: IRepairBayItem['status']): string {
  switch (status) {
    case 'done':
      return 'bg-emerald-500/20 text-emerald-400';
    case 'in-progress':
      return 'bg-blue-500/20 text-blue-400';
    case 'parts-needed':
      return 'bg-red-500/20 text-red-400';
    case 'queued':
    default:
      return 'bg-surface-raised/20 text-text-theme-secondary';
  }
}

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
export function RepairTicketRow({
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

  return (
    <Card className="p-3" data-testid={`repair-ticket-${ticket.ticketId}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-accent/20 text-accent">
            {repairKindDisplayLabel(ticket.kind)}
          </Badge>
          {ticket.componentName && (
            <span className="text-text-theme-primary text-sm">
              {ticket.componentName}
            </span>
          )}
          {ticket.location && (
            <span className="text-text-theme-secondary text-xs">
              {unitLocationDisplayLabel(ticket.location)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span
            className="text-text-theme-secondary"
            data-testid={`repair-ticket-hours-${ticket.ticketId}`}
          >
            {formatTechHours(ticket.expectedHours)}h
          </span>

          <span
            className={
              ticket.partsReady || fromStores
                ? 'text-emerald-400'
                : 'text-amber-400'
            }
            data-testid={`repair-ticket-parts-${ticket.ticketId}`}
          >
            {partsText}
          </span>

          <Badge className={statusClasses(status)}>
            {repairStatusDisplayLabel(status === 'done' ? 'completed' : status)}
          </Badge>

          {/* Priority reorder controls — the only mutation (design D3). */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={isFirst}
              aria-label="Raise repair priority"
              className="text-text-theme-secondary hover:text-text-theme-primary disabled:cursor-not-allowed disabled:opacity-30"
              data-testid={`repair-ticket-up-${ticket.ticketId}`}
            >
              <AppIcon name="arrow-up" size="inline" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={isLast}
              aria-label="Lower repair priority"
              className="text-text-theme-secondary hover:text-text-theme-primary disabled:cursor-not-allowed disabled:opacity-30"
              data-testid={`repair-ticket-down-${ticket.ticketId}`}
            >
              <AppIcon name="arrow-down" size="inline" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}

// =============================================================================
// Unit Group
// =============================================================================

interface RepairUnitGroupProps {
  /** The unit this group belongs to. */
  readonly unitId: string;
  /** The unit's name; a unit that has left the roster shows its id. */
  readonly unitName?: string;
  /** The tickets for this unit, in current work order. */
  readonly tickets: readonly IRepairBayItem[];
  /** Ids of the tickets the campaign's stores can fill. */
  readonly inStores?: ReadonlySet<string>;
  /**
   * Reorder callback — receives the full post-move ticket-id order for
   * this unit group.
   */
  readonly onReorder: (orderedTicketIds: readonly string[]) => void;
}

/**
 * One unit's repair-ticket group. Reorder swaps adjacent tickets and
 * hands the full new order up to the page, which persists it.
 */
export function RepairUnitGroup({
  unitId,
  unitName,
  tickets,
  inStores,
  onReorder,
}: RepairUnitGroupProps): React.ReactElement {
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
    <div className="space-y-2" data-testid={`repair-unit-group-${unitId}`}>
      <h3 className="text-text-theme-primary text-sm font-semibold">
        {unitName ?? unitId}
        <span className="text-text-theme-muted ml-2 text-xs font-normal">
          {tickets.length} {tickets.length === 1 ? 'ticket' : 'tickets'}
        </span>
      </h3>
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
    </div>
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
  onReorder,
  focusUnitId,
}: RepairBayProps): React.ReactElement {
  if (repairBay.length === 0) {
    return (
      <BayEmpty
        title="No Repair Tickets"
        message="Repair tickets appear here after a battle damages a unit."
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

  return (
    <div className="space-y-6" data-testid="repair-bay-queue">
      {unitIds.map((unitId) => (
        <RepairUnitGroup
          key={unitId}
          unitId={unitId}
          unitName={units.find((unit) => unit.unitId === unitId)?.unitName}
          tickets={grouped.get(unitId) ?? []}
          inStores={inStores}
          onReorder={onReorder}
        />
      ))}
    </div>
  );
}

export default RepairBay;
