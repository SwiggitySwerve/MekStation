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

import {
  repairKindShortLabel,
  repairWorkLabel,
} from '@/components/campaign/campaignStatusLabels';
import { type AppIconName } from '@/components/ui/AppIcon';
import { Badge } from '@/components/ui/Badge';
import { Card, CardSection } from '@/components/ui/Card';
import { LogSign } from '@/components/ui/Log';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import {
  type IRepairTicket,
  type RepairTicketKind,
} from '@/types/campaign/RepairTicket';
import { plural } from '@/utils/formatting/plural';

export interface RepairPreviewPanelProps {
  /** This battle's tickets; null when they could not be worked out. */
  readonly tickets: readonly IRepairTicket[] | null;
}

interface IWorkGroup {
  readonly kind: RepairTicketKind;
  readonly label: string;
  count: number;
  hours: number;
}

/**
 * Group tickets by what their work is called: the kind, with a platoon's or
 * squad's replacements apart. Returns insertion-ordered entries so the
 * UI can iterate without sorting.
 */
function groupByWork(tickets: readonly IRepairTicket[]): readonly IWorkGroup[] {
  const map = new Map<string, IWorkGroup>();
  for (const t of tickets) {
    const label = repairWorkLabel(t, repairKindShortLabel);
    const existing = map.get(label);
    if (existing) {
      existing.count += 1;
      existing.hours += t.expectedHours;
    } else {
      map.set(label, {
        kind: t.kind,
        label,
        count: 1,
        hours: t.expectedHours,
      });
    }
  }
  return Array.from(map.values());
}

const KIND_ICONS: Readonly<Record<RepairTicketKind, AppIconName>> = {
  armor: 'shield',
  structure: 'structure',
  component: 'equipment',
  ammo: 'ammo',
  'heat-recovery': 'flame',
};

/** The work as its icon; a kind saved without one keeps its word. */
function WorkSign({
  group: { kind, label },
}: {
  readonly group: IWorkGroup;
}): React.ReactElement {
  if (!Object.hasOwn(KIND_ICONS, kind)) return <>{label}</>;
  // A platoon's or squad's replacements are people, not structure.
  const icon = label === 'Replacements' ? 'add-person' : KIND_ICONS[kind];
  return <LogSign icon={icon} word={label} title={label} />;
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
              ? 'This battle opens no repair jobs.'
              : 'No repair figures are available for this battle.'}
          </p>
        </CardSection>
      </Card>
    );
  }

  const groups = groupByWork(tickets);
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
                <LogSign
                  icon="repair"
                  word="Repair Tickets"
                  title="Repair Tickets"
                />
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
                <LogSign icon="clock" word="Tech-Hours" title="Tech-Hours" />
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
                key={g.label}
                className="border-border-theme-subtle flex items-center justify-between border-b py-2 last:border-b-0"
                data-testid={`repair-group-${g.kind}`}
              >
                <div className="flex items-center gap-3">
                  <Badge variant={kindBadgeVariant(g.kind)} size="sm">
                    <WorkSign group={g} />
                  </Badge>
                  <span className="text-text-theme-secondary text-xs">
                    {g.count}{' '}
                    <LogSign
                      icon="repair"
                      word={g.count === 1 ? 'ticket' : 'tickets'}
                      title={g.count === 1 ? 'Ticket' : 'Tickets'}
                    />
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
