/**
 * Read-only roster, readiness and repair overview for the campaign desk.
 * Deployment choices, rules and finances live in their own panels.
 * Solo Operations has no repair time yet, so open tickets never advance and
 * destroyed units cannot be restored; the panel says so instead of implying
 * active work.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import { useId, useMemo, type ReactElement } from 'react';

import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { repairStatusDisplayLabel } from '@/components/campaign/campaignStatusLabels';

import {
  buildRosterView,
  plural,
  variantSuffix,
  type IRosterView,
} from './soloRosterModel';
import {
  PilotFacts,
  RepairItems,
  SoloRosterUnitCard,
} from './SoloRosterUnitCard';

const subheadingClass = 'text-text-theme-primary text-sm font-semibold';

function openTickets(view: IRosterView): readonly IRepairTicket[] {
  return [
    ...view.units.flatMap((unit) => unit.repairs),
    ...view.unlinkedRepairs,
  ];
}

/** "13 repair tickets: 13 queued", counted by each ticket's saved status. */
function repairSummary(tickets: readonly IRepairTicket[]): string {
  if (tickets.length === 0) return 'No open repair tickets';
  const counts = new Map<string, number>();
  for (const ticket of tickets) {
    const label = repairStatusDisplayLabel(ticket.status).toLowerCase();
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts].map(([label, count]) => `${count} ${label}`);
  return `${plural(tickets.length, 'repair ticket')}: ${parts.join(', ')}`;
}

function repairNotice(
  view: IRosterView,
  ticketCount: number,
): string | undefined {
  const wrecks = view.units
    .filter((unit) => unit.entry.readiness === 'Destroyed')
    .map(({ entry: { unit } }) =>
      [unit.unitName, variantSuffix(unit.unitName, unit.chassisVariant)]
        .filter(Boolean)
        .join(' '),
    );
  if (wrecks.length === 0 && ticketCount === 0) return undefined;
  const lead = 'Repairs cannot progress in Solo Operations yet';
  return [
    wrecks.length > 0
      ? `${lead}, so ${wrecks.join(', ')} cannot be restored.`
      : `${lead}.`,
    ticketCount > 0 ? 'Open tickets keep their status and hours.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function SoloRosterPanel({
  desk,
}: {
  readonly desk: ISoloOperationDesk;
}): ReactElement {
  const headingId = useId();
  const reserveId = useId();
  const unlinkedId = useId();
  const view = useMemo(() => buildRosterView(desk), [desk]);
  const tickets = openTickets(view);
  const notice = repairNotice(view, tickets.length);
  const summary = [
    plural(view.units.length, 'unit'),
    `${view.counts.eligible} eligible`,
    ...(view.counts.risky > 0
      ? [`${view.counts.risky} eligible with risk`]
      : []),
    `${view.counts.blocked} not eligible`,
    repairSummary(tickets),
  ];
  return (
    <section
      aria-labelledby={headingId}
      className="border-border-theme bg-surface-base space-y-4 rounded-xl border p-4 shadow-sm"
      data-testid="solo-roster-panel"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-text-theme-primary font-semibold">
          Roster and Readiness
        </h2>
        <ul
          aria-label="Roster Summary"
          className="text-text-theme-secondary flex flex-wrap gap-x-3 gap-y-1 text-xs"
        >
          {summary.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </header>

      {notice ? (
        <p role="note" className="text-text-theme-secondary text-sm">
          {notice}
        </p>
      ) : null}

      {view.units.length > 0 ? (
        <ul aria-label="Roster Units" className="grid gap-3 lg:grid-cols-2">
          {view.units.map((unit) => (
            <li key={unit.entry.unit.unitId} className="min-w-0">
              <SoloRosterUnitCard view={unit} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-text-theme-secondary text-sm">
          No units on the roster.
        </p>
      )}

      {view.reserve.length > 0 ? (
        <section aria-labelledby={reserveId} className="space-y-2">
          <h3 id={reserveId} className={subheadingClass}>
            Reserve Pilots
          </h3>
          <ul aria-label="Reserve Pilots" className="grid gap-2 sm:grid-cols-2">
            {view.reserve.map((pilot) => (
              <li
                key={pilot.pilotId}
                className="border-border-theme-subtle flex flex-col gap-1 rounded-md border px-3 py-2"
              >
                <span className="text-text-theme-primary text-sm">
                  {pilot.pilotName}
                </span>
                <PilotFacts pilot={pilot} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {view.unlinkedRepairs.length > 0 ? (
        <section aria-labelledby={unlinkedId} className="space-y-2">
          <h3 id={unlinkedId} className={subheadingClass}>
            Repairs Without a Roster Unit
          </h3>
          <RepairItems
            tickets={view.unlinkedRepairs}
            label="Repairs Without a Roster Unit"
            showUnit
          />
        </section>
      ) : null}
    </section>
  );
}
