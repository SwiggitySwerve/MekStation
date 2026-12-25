/**
 * Report and receipt panels for the solo battle review. They show the
 * server-derived report and the applied receipt exactly as given.
 */
import { useId, type ReactElement, type ReactNode } from 'react';

import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IGameState } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { UnitEndSign } from '@/components/ui/LogKind';
import { formatCBills } from '@/types/campaign/Money';
import { BATTLE_RESULT_LABEL } from '@/types/gameplay/BattleResult';
import { plural } from '@/utils/formatting/plural';

import {
  pilotOrCrewState,
  type PilotOrCrewState,
} from '../recordSheetLiveFacts';
import { cellClass, panelClass } from '../soloUnitDisplay';
import { sideLabel, unitStatusLabel } from './soloReviewModel';

export function ReviewTableViewport({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}): ReactElement {
  return (
    <div
      role="group"
      aria-label={label}
      tabIndex={0}
      className="focus-visible:ring-text-theme-primary mt-3 overflow-x-auto rounded-sm focus-visible:ring-2 focus-visible:outline-none"
    >
      {children}
    </div>
  );
}

/** A dash for a value the unit does not have, said in words to screen readers. */
export function NoValue({ label }: { label: string }): ReactElement {
  // `relative` keeps the hidden words inside the table's scroll box.
  return (
    <span className="relative">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** "Pilot Wounds" while every unit has a pilot, else a heading true of all. */
export function pilotColumn(units: readonly (PilotOrCrewState | undefined)[]): {
  readonly heading: string;
  readonly cell: (people: PilotOrCrewState | undefined) => ReactNode;
} {
  const pilotsOnly = units.every((people) => people?.kind === 'pilot');
  return {
    heading: pilotsOnly ? 'Pilot Wounds' : 'Pilot or Crew',
    cell: (people) => {
      if (!people) return <NoValue label="No Pilot" />;
      if (people.kind === 'crew') return people.text;
      if (pilotsOnly) return people.wounds;
      return people.wounds === 0 ? 'Unhurt' : plural(people.wounds, 'Wound');
    },
  };
}

export function UnitReportTable({
  report,
  finalState,
}: {
  readonly report: IPostBattleReport;
  readonly finalState: IGameState;
}): ReactElement {
  const headingId = useId();
  const numeric = `${cellClass} text-right`;
  const people = pilotColumn(
    report.units.flatMap(({ unitId }) => {
      const state = finalState.units[unitId];
      return state ? [pilotOrCrewState(state)] : [];
    }),
  );
  return (
    <section
      aria-labelledby={headingId}
      className={panelClass}
      data-testid="solo-review-units"
    >
      <h2 id={headingId} className="text-text-theme-primary font-semibold">
        Unit Results
      </h2>
      <ReviewTableViewport label="Unit Results Table">
        <table className="w-full text-sm">
          <thead className="text-text-theme-secondary text-xs">
            <tr>
              <th scope="col" className={`${cellClass} text-left`}>
                Unit
              </th>
              <th scope="col" className={`${cellClass} text-left`}>
                Side
              </th>
              <th scope="col" className={numeric}>
                Damage Dealt
              </th>
              <th scope="col" className={numeric}>
                Damage Taken
              </th>
              <th scope="col" className={numeric}>
                Kills
              </th>
              <th scope="col" className={numeric}>
                Heat Problems
              </th>
              <th scope="col" className={numeric}>
                Physical Attacks
              </th>
              <th scope="col" className={numeric}>
                {people.heading}
              </th>
              <th scope="col" className={`${cellClass} text-left`}>
                Final Status
              </th>
            </tr>
          </thead>
          <tbody className="text-text-theme-primary">
            {report.units.map((unit) => {
              const state = finalState.units[unit.unitId];
              return (
                <tr
                  key={unit.unitId}
                  className="border-border-theme-subtle border-t"
                  data-testid={`solo-review-unit-${unit.unitId}`}
                >
                  <th scope="row" className={`${cellClass} text-left`}>
                    {unit.designation}
                  </th>
                  <td className={cellClass}>{sideLabel(unit.side)}</td>
                  <td className={numeric}>{unit.damageDealt}</td>
                  <td className={numeric}>{unit.damageReceived}</td>
                  <td className={numeric}>{unit.kills}</td>
                  <td className={numeric}>{unit.heatProblems}</td>
                  <td className={numeric}>{unit.physicalAttacks}</td>
                  <td className={numeric}>
                    {state
                      ? people.cell(pilotOrCrewState(state))
                      : 'Not Recorded'}
                  </td>
                  <td className={cellClass}>
                    <UnitEndSign
                      code={unitStatusLabel(state).toLowerCase()}
                      word={unitStatusLabel(state)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ReviewTableViewport>
    </section>
  );
}

function appliedAtLabel(appliedAt: string): string {
  const iso = new Date(appliedAt).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function SettlementReceiptPanel({
  receipt,
}: {
  readonly receipt: SoloSettlementReceipt;
}): ReactElement {
  const headingId = useId();
  const entries: readonly (readonly [string, string])[] = [
    ['Result', BATTLE_RESULT_LABEL[receipt.result]],
    ['Payment', formatCBills(receipt.payment)],
    ['Salvage Value', formatCBills(receipt.salvageValue)],
    ['Repair Tickets', String(receipt.repairTickets)],
    [
      'Pilots Updated',
      String(receipt.pilotIds.length + (receipt.crewIds?.length ?? 0)),
    ],
    ['Units Updated', String(receipt.unitIds.length)],
  ];
  return (
    <section
      aria-labelledby={headingId}
      className={panelClass}
      data-testid="solo-review-receipt"
    >
      <h2 id={headingId} className="text-text-theme-primary font-semibold">
        Battle Result Applied
      </h2>
      <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-3">
        {entries.map(([label, value]) => (
          <div key={label}>
            <dt className="text-text-theme-secondary text-xs">{label}</dt>
            <dd className="text-text-theme-primary text-sm font-medium">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-text-theme-muted mt-3 text-xs wrap-anywhere">
        Applied{' '}
        <time dateTime={receipt.appliedAt}>
          {appliedAtLabel(receipt.appliedAt)}
        </time>
        {` · Receipt for ${receipt.matchId}`}
      </p>
    </section>
  );
}
