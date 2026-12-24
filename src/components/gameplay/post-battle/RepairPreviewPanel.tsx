/**
 * RepairPreviewPanel
 *
 * Renders the Wave 3b `IRepairTicket[]` queue as a preview of the
 * work the campaign tech crew will need to complete. Groups by ticket
 * kind and surfaces the total tech-hours the queue represents.
 *
 * Pure presentational — caller fetches the tickets from the repair
 * queue builder before render.
 *
 * @module components/gameplay/post-battle/RepairPreviewPanel
 */

import React from 'react';

import { repairKindShortLabel } from '@/components/campaign/campaignStatusLabels';
import { Badge } from '@/components/ui/Badge';
import { Card, CardSection } from '@/components/ui/Card';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import {
  type IRepairTicket,
  type RepairTicketKind,
} from '@/types/campaign/RepairTicket';
import { plural } from '@/utils/formatting/plural';

export interface RepairPreviewPanelProps {
  /** This battle's tickets; null while the campaign has not worked them out. */
  readonly tickets: readonly IRepairTicket[] | null;
}

/**
 * Group tickets by `kind`. Returns insertion-ordered entries so the
 * UI can iterate without sorting.
 */
function groupByKind(
  tickets: readonly IRepairTicket[],
): ReadonlyArray<{ kind: RepairTicketKind; count: number; hours: number }> {
  const map = new Map<
    RepairTicketKind,
    { kind: RepairTicketKind; count: number; hours: number }
  >();
  for (const t of tickets) {
    const existing = map.get(t.kind);
    if (existing) {
      existing.count += 1;
      existing.hours += t.expectedHours;
    } else {
      map.set(t.kind, { kind: t.kind, count: 1, hours: t.expectedHours });
    }
  }
  return Array.from(map.values());
}

function kindBadgeVariant(
  kind: RepairTicketKind,
): 'amber' | 'red' | 'orange' | 'cyan' | 'slate' {
  switch (kind) {
    case 'armor':
      return 'amber';
    case 'structure':
      return 'red';
    case 'component':
      return 'orange';
    case 'ammo':
      return 'cyan';
    case 'heat-recovery':
      return 'slate';
    default:
      return 'slate';
  }
}

export function RepairPreviewPanel({
  tickets,
}: RepairPreviewPanelProps): React.ReactElement {
  if (!tickets?.length) {
    return (
      <Card data-testid="repair-preview-panel">
        <CardSection title="Repair Preview" titleColor="cyan">
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="repair-empty"
          >
            {tickets
              ? 'No repairs needed — all units returned in service.'
              : 'Repairs are worked out when the campaign day advances.'}
          </p>
        </CardSection>
      </Card>
    );
  }

  const groups = groupByKind(tickets);
  const totalHours = tickets.reduce((sum, t) => sum + t.expectedHours, 0);
  const unmatchedParts = tickets.reduce(
    (sum, t) =>
      sum +
      t.partsRequired
        .filter((p) => !p.matched)
        .reduce((acc, p) => acc + p.quantity, 0),
    0,
  );

  return (
    <Card data-testid="repair-preview-panel">
      <CardSection title="Repair Preview" titleColor="cyan">
        <div className="space-y-3">
          <div
            className="bg-surface-raised/30 flex items-center justify-between rounded-md p-3 text-sm"
            data-testid="repair-totals"
          >
            <div>
              <div className="text-text-theme-secondary text-xs">
                Tickets Queued
              </div>
              <div
                className="text-text-theme-primary font-mono text-lg"
                data-testid="repair-ticket-count"
              >
                {tickets.length}
              </div>
            </div>
            <div className="text-right">
              <div className="text-text-theme-secondary text-xs">
                Tech-Hours
              </div>
              <div
                className="font-mono text-lg text-cyan-400"
                data-testid="repair-total-hours"
              >
                {formatTechHours(totalHours)}
              </div>
            </div>
          </div>

          {unmatchedParts > 0 ? (
            <div
              className="text-xs text-amber-400"
              data-testid="repair-unmatched-parts"
            >
              {plural(unmatchedParts, 'part')} to buy before work can start.
            </div>
          ) : null}

          <ul className="divide-border-theme-subtle">
            {groups.map((g) => (
              <li
                key={g.kind}
                className="border-border-theme-subtle flex items-center justify-between border-b py-2 last:border-b-0"
                data-testid={`repair-group-${g.kind}`}
              >
                <div className="flex items-center gap-3">
                  <Badge variant={kindBadgeVariant(g.kind)} size="sm">
                    {repairKindShortLabel(g.kind)}
                  </Badge>
                  <span className="text-text-theme-secondary text-xs">
                    {plural(g.count, 'ticket')}
                  </span>
                </div>
                <div className="text-text-theme-primary font-mono text-sm">
                  {formatTechHours(g.hours)} h
                </div>
              </li>
            ))}
          </ul>
        </div>
      </CardSection>
    </Card>
  );
}
