/** Changes first. The same disclosure expands both tables, including on phones.
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import Link from 'next/link';
import { useState } from 'react';

import type {
  DesignComparisonResult,
  ILoadedDesign,
} from '@/pages-modules/compare/designCompareLoader';
import type {
  IArmorDiffRow,
  IArmorSides,
  IEquipmentDiffEntry,
  IStatDiffRow,
} from '@/pages-modules/compare/designDiff';

import { Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import styles from './DesignDiffView.module.css';

type Ready = Extract<DesignComparisonResult, { status: 'ready' }>;

const cell = 'px-1 py-1 align-top sm:px-3';
const labelCell = cell + ' text-text-theme-secondary text-left font-normal';
const table =
  styles.table +
  ' w-full table-fixed text-right text-sm leading-snug tabular-nums';
const signedChange = new Intl.NumberFormat('en-US', {
  signDisplay: 'exceptZero',
  useGrouping: false,
  maximumFractionDigits: 6,
});

/** `'LEFT_WING'` -> `'Left Wing'`; names already in words stay as written. */
function placeName(location: string): string {
  if (location !== location.toUpperCase()) return location;
  return location
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');
}

function versionLine(design: ILoadedDesign): string | null {
  if (design.version === undefined) return null;
  const version = 'v' + design.version;
  if (design.isCurrent) return version + ' · latest';
  return design.currentVersion === undefined
    ? version
    : version + ' · latest v' + design.currentVersion;
}

function SideHeader({
  label,
  design,
  note,
}: {
  label: string;
  design: ILoadedDesign;
  note: string | null;
}) {
  return (
    <div className="min-w-0 px-2 py-1.5 sm:px-3">
      <div className="text-text-theme-secondary text-xs">{label}</div>
      <Link
        href={design.href}
        className="text-text-theme-primary flex min-h-11 items-center text-sm leading-tight font-semibold hover:underline sm:text-base"
      >
        {design.label}
      </Link>
      {note && <div className="text-text-theme-secondary text-xs">{note}</div>}
    </div>
  );
}

function Missing({ label }: { label: string }) {
  return (
    <span className="text-text-theme-secondary">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function Columns({ armor = false }: { armor?: boolean }) {
  return (
    <thead className="bg-surface-raised/60 text-text-theme-secondary text-xs">
      <tr>
        <th className={cell + ' w-[29%] text-left'} scope="col">
          {armor ? 'Armor' : 'Stat'}
        </th>
        <th className={cell} scope="col">
          Design
        </th>
        <th className={cell} scope="col">
          Base
        </th>
        <th className={cell + ' w-[14%]'} scope="col">
          <span aria-hidden="true">Δ</span>
          <span className="sr-only">Change</span>
        </th>
      </tr>
    </thead>
  );
}

function ChangeRow({
  changed,
  label,
  children,
}: {
  changed: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <tr
      className={
        changed
          ? 'bg-accent/5 shadow-[inset_2px_0_0_var(--accent-primary)]'
          : undefined
      }
    >
      <th scope="row" className={labelCell}>
        {label}
        {changed && <span className="sr-only"> Changed</span>}
      </th>
      {children}
    </tr>
  );
}

function ChangeValue({ delta, changed }: { delta?: number; changed: boolean }) {
  return (
    <td className={cell + (changed ? 'text-accent font-semibold' : '')}>
      {delta === undefined || !changed ? null : delta === 0 && changed ? (
        <span title="Redistributed">
          <span aria-hidden="true">↔</span>
          <span className="sr-only">Redistributed</span>
        </span>
      ) : (
        signedChange.format(delta)
      )}
    </td>
  );
}

function StatsTable({ rows }: { rows: readonly IStatDiffRow[] }) {
  return (
    <table className={table} aria-label="Design statistics">
      <Columns />
      <tbody className="divide-border-theme/50 divide-y">
        {rows.map((row) => (
          <ChangeRow key={row.label} label={row.label} changed={row.changed}>
            <td className={cell}>
              {row.design ?? <Missing label="Not recorded" />}
            </td>
            <td className={cell}>
              {row.base ?? <Missing label="Not recorded" />}
            </td>
            <ChangeValue delta={row.delta} changed={row.changed} />
          </ChangeRow>
        ))}
      </tbody>
    </table>
  );
}

function ArmorValue({ sides }: { sides: IArmorSides | null }) {
  if (!sides) return <Missing label="No location" />;
  return (
    <>
      {sides.front}
      {sides.rear !== undefined && (
        <>
          {' '}
          <span className="text-text-theme-secondary block text-xs">
            {sides.rear} rear
          </span>
        </>
      )}
    </>
  );
}

function ArmorTable({ rows }: { rows: readonly IArmorDiffRow[] }) {
  return (
    <table className={table} aria-label="Armor by location">
      <Columns armor />
      <tbody className="divide-border-theme/50 divide-y">
        {rows.map((row) => (
          <ChangeRow
            key={row.location}
            label={placeName(row.location)}
            changed={row.changed}
          >
            <td className={cell}>
              <ArmorValue sides={row.design} />
            </td>
            <td className={cell}>
              <ArmorValue sides={row.base} />
            </td>
            <ChangeValue delta={row.delta} changed={row.changed} />
          </ChangeRow>
        ))}
      </tbody>
    </table>
  );
}

function EquipmentList({
  entries,
  added,
}: {
  entries: readonly IEquipmentDiffEntry[];
  added: boolean;
}) {
  if (!entries.length) return null;
  return (
    <ul
      aria-label={added ? 'Added equipment' : 'Removed equipment'}
      className="space-y-1"
    >
      {entries.map((entry) => (
        <li
          key={JSON.stringify([entry.name, entry.location, entry.rear])}
          className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,36%)] gap-x-2"
        >
          <span
            aria-hidden="true"
            className={added ? 'text-emerald-400' : 'text-rose-400'}
          >
            {added ? '+' : '−'}
          </span>
          <span>
            {entry.count} × {entry.name}
          </span>
          <span className="text-text-theme-secondary text-right">
            {placeName(entry.location)}
            {entry.rear && ' (rear-facing)'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function EquipmentSection({ result }: { result: Ready }) {
  const { recorded, added, removed } = result.diff.equipment;
  if (recorded && !added.length && !removed.length) return null;
  return (
    <section
      aria-label="Equipment"
      className="space-y-1.5 px-2 py-2 text-sm sm:px-3"
    >
      {recorded ? (
        <>
          <EquipmentList entries={added} added />
          <EquipmentList entries={removed} added={false} />
        </>
      ) : (
        <p className="text-text-theme-secondary">
          Equipment list missing. Cannot compare mounts.
        </p>
      )}
    </section>
  );
}

export function DesignDiffView({
  result,
}: {
  result: Ready;
}): React.ReactElement {
  const { design, base, diff } = result;
  const [showAll, setShowAll] = useState(false);
  const stats = diff.stats.filter((row) => showAll || row.changed);
  const armor = diff.armor.filter((row) => showAll || row.changed);
  const hasUnchanged =
    diff.stats.some((row) => !row.changed) ||
    diff.armor.some((row) => !row.changed);
  const { unchangedCount, recorded } = diff.equipment;
  const noChanges =
    !diff.stats.some((row) => row.changed) &&
    !diff.armor.some((row) => row.changed) &&
    !diff.equipment.added.length &&
    !diff.equipment.removed.length;
  return (
    <Card
      variant="dark"
      className="divide-border-theme/60 text-text-theme-primary @container min-w-0 divide-y p-0! [overflow-wrap:anywhere]"
      data-testid="design-comparison"
    >
      <div className="divide-border-theme/60 grid grid-cols-1 divide-y @min-[18rem]:grid-cols-2 @min-[18rem]:divide-x @min-[18rem]:divide-y-0">
        <SideHeader label="Design" design={design} note={versionLine(design)} />
        <SideHeader
          label={
            base.source === 'lineage' ? 'Recorded original' : 'Chosen base'
          }
          design={base}
          note={base.ref.kind === 'stock' ? 'Stock' : versionLine(base)}
        />
      </div>
      {diff.warnings.length > 0 && (
        <div
          role="status"
          className="bg-amber-500/10 p-2 text-sm text-amber-200"
        >
          {diff.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}
      {(recorded || hasUnchanged) && (
        <div className="flex flex-wrap items-center justify-between gap-x-1 px-2 sm:px-3">
          {recorded && (
            <span className="text-text-theme-secondary py-1 text-xs">{`${unchangedCount} mount${unchangedCount === 1 ? '' : 's'} unchanged`}</span>
          )}
          {hasUnchanged && (
            <button
              type="button"
              aria-expanded={showAll}
              className="text-accent hover:bg-surface-raised ml-auto flex min-h-[44px] items-center justify-center gap-1 px-1! py-1! text-sm!"
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? 'Changes only' : 'Show all'}
              <AppIcon
                name={showAll ? 'chevron-up' : 'chevron-down'}
                size="inline"
              />
            </button>
          )}
        </div>
      )}
      {stats.length > 0 && <StatsTable rows={stats} />}

      {armor.length > 0 && <ArmorTable rows={armor} />}
      {!diff.armor.length && (
        <p className="text-text-theme-secondary p-2 text-sm">
          No location armor recorded.
        </p>
      )}
      {noChanges && diff.equipment.recorded && (
        <p className="px-2 py-2 text-sm font-medium sm:px-3">No changes</p>
      )}
      <EquipmentSection result={result} />
    </Card>
  );
}
