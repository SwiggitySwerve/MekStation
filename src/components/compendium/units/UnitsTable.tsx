import Link from 'next/link';

import { Badge, Card, TechBaseBadge, WeightClassBadge } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { IUnitEntry } from '@/types/pages';
import { unitFamilyKey } from '@/types/unit/UnitIndex';

import { rulesLevelLabel, SortColumn, SortDirection } from './units.helpers';

interface UnitsTableProps {
  units: IUnitEntry[];
  sort: { column: SortColumn; direction: SortDirection };
  onSort: (column: SortColumn) => void;
  /** Battle Value is still being calculated for these rows. */
  bvPending?: boolean;
}

export function UnitsTable({
  units,
  sort,
  onSort,
  bvPending,
}: UnitsTableProps): React.ReactElement {
  return (
    <Card variant="dark" className="overflow-hidden pb-20">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px]">
          <thead className="bg-surface-base">
            <tr className="text-text-theme-secondary text-left text-xs tracking-wide uppercase">
              <SortableHeader
                label="Chassis"
                column="chassis"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
              />
              <SortableHeader
                label="Model"
                column="variant"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
              />
              <SortableHeader
                label="Weight"
                column="tonnage"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-20 text-right"
              />
              <SortableHeader
                label="Year"
                column="year"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-16 text-right"
              />
              <SortableHeader
                label="Class"
                column="weightClass"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-24"
              />
              <SortableHeader
                label="Tech"
                column="techBase"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-28"
              />
              <SortableHeader
                label="Type"
                column="unitType"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-28"
              />
              <SortableHeader
                label="Level"
                column="rulesLevel"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-16"
              />
              <SortableHeader
                label="BV"
                column="bv"
                currentColumn={sort.column}
                direction={sort.direction}
                onSort={onSort}
                className="w-16 text-right"
              />
            </tr>
          </thead>
          <tbody className="divide-border-theme-subtle/50 divide-y">
            {units.length === 0 ? (
              <tr>
                <td
                  colSpan={9}
                  className="text-text-theme-secondary px-3 py-8 text-center"
                >
                  No units found matching your filters
                </td>
              </tr>
            ) : (
              units.map((unit) => (
                <tr
                  key={unitFamilyKey(unit.id, unit.family)}
                  className="hover:bg-surface-raised/30 transition-colors"
                >
                  <td className="px-3 py-2">
                    <UnitDetailLink unit={unit} />
                  </td>
                  <td className="text-text-theme-primary/80 px-3 py-2 text-sm whitespace-nowrap">
                    {unit.variant}
                  </td>
                  <td className="text-text-theme-primary/80 px-3 py-2 text-right font-mono text-sm">
                    {unit.tonnage} t
                  </td>
                  <td className="text-text-theme-secondary px-3 py-2 text-right font-mono text-sm">
                    {unit.year ?? '—'}
                  </td>
                  <td className="px-3 py-2">
                    <WeightClassBadge weightClass={unit.weightClass} />
                  </td>
                  <td className="px-3 py-2">
                    <TechBaseBadge
                      techBase={unit.techBase}
                      isMixedTech={unit.isMixedTech}
                    />
                  </td>
                  <td className="text-text-theme-secondary px-3 py-2 text-sm whitespace-nowrap">
                    <Badge variant="muted">
                      {unit.unitType === 'BattleMech' ? 'Mek' : unit.unitType}
                    </Badge>
                  </td>
                  <td className="text-text-theme-secondary px-3 py-2 font-mono text-xs whitespace-nowrap">
                    {rulesLevelLabel(unit.rulesLevel)}
                  </td>
                  <td className="text-accent px-3 py-2 text-right font-mono text-xs font-medium whitespace-nowrap">
                    {unit.bv?.toLocaleString() ?? (bvPending ? 'Pending' : '—')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function UnitDetailLink({
  unit,
}: {
  readonly unit: IUnitEntry;
}): React.ReactElement {
  const href = `/compendium/units/${encodeURIComponent(unit.id)}${unit.family && unit.family !== 'battlemechs' ? `?family=${unit.family}` : ''}`;

  return (
    <Link
      href={href}
      onClick={(event) => {
        if (
          process.env.NODE_ENV !== 'production' ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey ||
          event.shiftKey
        ) {
          return;
        }

        event.preventDefault();
        window.location.assign(href);
      }}
      className="group"
    >
      <span className="text-text-theme-primary group-hover:text-accent text-sm font-medium whitespace-nowrap transition-colors">
        {unit.chassis}
      </span>
    </Link>
  );
}

interface SortableHeaderProps {
  label: string;
  column: SortColumn;
  currentColumn: SortColumn;
  direction: SortDirection;
  onSort: (column: SortColumn) => void;
  className?: string;
}

function SortableHeader({
  label,
  column,
  currentColumn,
  direction,
  onSort,
  className = '',
}: SortableHeaderProps) {
  const isActive = column === currentColumn;
  const isRightAligned = className.includes('text-right');
  const ariaSort = isActive
    ? direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';

  return (
    <th aria-sort={ariaSort} className={`px-3 py-2 font-medium ${className}`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        aria-label={`Sort by ${label}`}
        className={`hover:text-text-theme-primary focus-visible:ring-accent flex w-full cursor-pointer items-center gap-1 rounded-sm tracking-wide uppercase transition-colors select-none focus-visible:ring-2 focus-visible:outline-none ${isRightAligned ? 'justify-end' : ''}`}
      >
        {label}
        {isActive && (
          <span className="text-accent text-[10px]">
            {direction === 'asc' ? (
              <AppIcon name="arrow-up" size="inline" aria-hidden="true" />
            ) : (
              <AppIcon name="arrow-down" size="inline" aria-hidden="true" />
            )}
          </span>
        )}
      </button>
    </th>
  );
}
