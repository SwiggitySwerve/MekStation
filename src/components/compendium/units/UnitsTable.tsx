import Link from 'next/link';
import { useMemo } from 'react';

import type { DataColumn } from '@/components/ui';

import {
  AppIcon,
  Badge,
  Card,
  DataTable,
  TechBaseBadge,
  WeightClassBadge,
} from '@/components/ui';
import { IUnitEntry } from '@/types/pages';
import { isLookUpOnlyFamily, unitFamilyKey } from '@/types/unit/UnitIndex';
import { fullChassis } from '@/utils/unit/composeUnitName';

import { rulesLevelLabel, SortColumn, SortDirection } from './units.helpers';

interface UnitsTableProps {
  units: IUnitEntry[];
  sort: { column: SortColumn; direction: SortDirection };
  onSort: (column: SortColumn) => void;
  /** Battle Value is still being calculated for these rows. */
  bvPending?: boolean;
  /** Columns that say nothing in this list, such as one type for every unit. */
  hiddenColumns?: readonly SortColumn[];
}

/**
 * The unit library's columns, keyed by the column each one sorts by. A row
 * without a Battle Value reads "Pending" while values are still loading.
 */
function unitColumns(
  bvPending: boolean | undefined,
): readonly DataColumn<IUnitEntry, SortColumn>[] {
  return [
    {
      key: 'chassis',
      header: 'Chassis',
      sortable: true,
      lead: true,
      cell: (unit) => <UnitDetailLink unit={unit} />,
    },
    {
      key: 'variant',
      header: 'Model',
      sortable: true,
      lead: true,
      className: '@min-[34rem]:whitespace-nowrap',
      cell: (unit) => unit.variant,
    },
    {
      key: 'tonnage',
      header: 'Weight',
      sortable: true,
      numeric: true,
      className: 'w-20 whitespace-nowrap',
      mark: <AppIcon name="weight" size="inline" />,
      cell: (unit) => (unit.tonnage > 0 ? `${unit.tonnage} t` : '—'),
    },
    {
      key: 'year',
      header: 'Year',
      sortable: true,
      numeric: true,
      className: 'w-16',
      mark: <AppIcon name="calendar" size="inline" />,
      cell: (unit) => unit.year ?? '—',
    },
    {
      key: 'weightClass',
      header: 'Class',
      sortable: true,
      className: 'w-24',
      cell: (unit) =>
        // A look-up unit's class would be made up: it has no weight, or is a weapon.
        isLookUpOnlyFamily(unit.family) ? (
          '—'
        ) : (
          <WeightClassBadge weightClass={unit.weightClass} />
        ),
    },
    {
      key: 'techBase',
      header: 'Tech',
      sortable: true,
      className: 'w-28',
      cell: (unit) => (
        <TechBaseBadge
          techBase={unit.techBase}
          isMixedTech={unit.isMixedTech}
        />
      ),
    },
    {
      key: 'unitType',
      header: 'Type',
      sortable: true,
      // A class such as "Medium DropShip" says it already.
      isBlank: (unit) => unit.weightClass.includes(unit.unitType),
      className: 'w-28 whitespace-nowrap',
      cell: (unit) => (
        <Badge variant="muted">
          {unit.unitType === 'BattleMech' ? 'Mek' : unit.unitType}
        </Badge>
      ),
    },
    {
      key: 'rulesLevel',
      header: 'Level',
      sortable: true,
      className: 'w-16 whitespace-nowrap',
      cell: (unit) => rulesLevelLabel(unit.rulesLevel),
    },
    {
      key: 'bv',
      header: 'BV',
      mark: 'BV',
      lead: true,
      sortable: true,
      numeric: true,
      // On a phone it stands right, so the values of a list compare at a glance.
      className: 'w-16 whitespace-nowrap @max-[34rem]:ml-auto',
      cell: (unit) => (
        <span className="text-accent font-medium">
          {unit.bv?.toLocaleString() ?? (bvPending ? 'Pending' : '—')}
        </span>
      ),
    },
  ];
}

export function UnitsTable({
  units,
  sort,
  onSort,
  bvPending,
  hiddenColumns,
}: UnitsTableProps): React.ReactElement {
  const columns = useMemo(
    () =>
      unitColumns(bvPending).filter(
        (column) => !hiddenColumns?.includes(column.key),
      ),
    [bvPending, hiddenColumns],
  );

  return (
    <Card variant="dark" className="overflow-hidden">
      <DataTable
        label="Units"
        columns={columns}
        rows={units}
        rowKey={(unit) => unitFamilyKey(unit.id, unit.family)}
        sort={sort}
        onSort={onSort}
        empty="No units found matching your filters"
        lines
        className="min-w-max md:min-w-[1000px] @max-[34rem]:min-w-0"
      />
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
      prefetch={false}
      href={href}
      className="group flex items-center pointer-coarse:min-h-11"
    >
      <span className="text-text-theme-primary group-hover:text-accent text-sm font-medium transition-colors @min-[34rem]:whitespace-nowrap">
        {fullChassis(unit)}
      </span>
    </Link>
  );
}
