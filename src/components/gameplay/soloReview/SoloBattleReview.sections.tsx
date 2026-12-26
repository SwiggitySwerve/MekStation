/**
 * Report and receipt panels for the solo battle review. They show the
 * server-derived report and the applied receipt exactly as given.
 */
import { useId, type ReactElement, type ReactNode } from 'react';

import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IGameState } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { DataTable, type DataColumn } from '@/components/ui/DataTable';
import { KindSign, LogMoney, UnitEndSign } from '@/components/ui/LogKind';
import { formatCBills } from '@/types/campaign/Money';
import { BATTLE_RESULT_LABEL } from '@/types/gameplay/BattleResult';

import {
  pilotOrCrewState,
  type PilotOrCrewState,
} from '../recordSheetLiveFacts';
import { panelClass } from '../soloUnitDisplay';
import { sideLabel, unitStatusLabel } from './soloReviewModel';

/** A dash for a value the unit does not have, said in words to screen readers. */
export function NoValue({ label }: { label: string }): ReactElement {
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
      if (people.wounds === 0) return <KindSign kind="intact" word="Unhurt" />;
      return (
        <>
          {people.wounds}{' '}
          <KindSign
            kind="wounded"
            word={people.wounds === 1 ? 'Wound' : 'Wounds'}
          />
        </>
      );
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
  const people = pilotColumn(
    report.units.flatMap(({ unitId }) => {
      const state = finalState.units[unitId];
      return state ? [pilotOrCrewState(state)] : [];
    }),
  );
  const columns: readonly DataColumn<IPostBattleReport['units'][number]>[] = [
    {
      key: 'unit',
      header: 'Unit',
      cell: (unit) => unit.designation,
      rowHeader: true,
    },
    { key: 'side', header: 'Side', cell: (unit) => sideLabel(unit.side) },
    {
      key: 'dealt',
      header: 'Damage Dealt',
      cell: (unit) => unit.damageDealt,
      numeric: true,
    },
    {
      key: 'taken',
      header: 'Damage Taken',
      cell: (unit) => unit.damageReceived,
      numeric: true,
    },
    {
      key: 'kills',
      header: 'Kills',
      cell: (unit) => unit.kills,
      numeric: true,
    },
    {
      key: 'heat',
      header: 'Heat Problems',
      cell: (unit) => unit.heatProblems,
      numeric: true,
    },
    {
      key: 'physical',
      header: 'Physical Attacks',
      cell: (unit) => unit.physicalAttacks,
      numeric: true,
    },
    {
      key: 'people',
      header: people.heading,
      cell: ({ unitId }) => {
        const state = finalState.units[unitId];
        return state ? people.cell(pilotOrCrewState(state)) : 'Not Recorded';
      },
      numeric: true,
    },
    {
      key: 'status',
      header: 'Final Status',
      cell: ({ unitId }) => {
        const status = unitStatusLabel(finalState.units[unitId]);
        return <UnitEndSign code={status.toLowerCase()} word={status} />;
      },
    },
  ];
  return (
    <section
      aria-labelledby={headingId}
      className={panelClass}
      data-testid="solo-review-units"
    >
      <h2 id={headingId} className="text-text-theme-primary font-semibold">
        Unit Results
      </h2>
      <DataTable
        className="mt-3"
        label="Unit Results"
        blocks
        columns={columns}
        rows={report.units}
        rowKey={(unit) => unit.unitId}
        rowProps={(unit) => ({
          'data-testid': `solo-review-unit-${unit.unitId}`,
        })}
      />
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
  const entries: readonly (readonly [string, ReactNode])[] = [
    [
      'Result',
      <KindSign
        key="result"
        kind={receipt.result}
        word={BATTLE_RESULT_LABEL[receipt.result]}
      />,
    ],
    [
      'Payment',
      <LogMoney key="payment" text={formatCBills(receipt.payment)} />,
    ],
    [
      'Salvage Value',
      <LogMoney key="salvage" text={formatCBills(receipt.salvageValue)} />,
    ],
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
