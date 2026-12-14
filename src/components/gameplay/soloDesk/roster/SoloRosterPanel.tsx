/**
 * Read-only roster, readiness and repair overview for the campaign desk.
 * Deployment choices, rules and finances live in their own panels.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import { useId, useMemo, type ReactElement } from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { buildRosterView, plural } from './soloRosterModel';
import {
  PilotFacts,
  RepairItems,
  SoloRosterUnitCard,
} from './SoloRosterUnitCard';

const subheadingClass = 'text-text-theme-primary text-sm font-semibold';

export function SoloRosterPanel({
  desk,
}: {
  readonly desk: ISoloOperationDesk;
}): ReactElement {
  const headingId = useId();
  const reserveId = useId();
  const unlinkedId = useId();
  const view = useMemo(() => buildRosterView(desk), [desk]);
  const summary = [
    plural(view.units.length, 'unit'),
    `${view.counts.eligible} eligible`,
    ...(view.counts.risky > 0
      ? [`${view.counts.risky} eligible with risk`]
      : []),
    `${view.counts.blocked} not eligible`,
    plural(view.activeRepairs, 'active repair'),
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
