import Link from 'next/link';
import { useRef, useState } from 'react';

import type { IChassisEntry, IChassisIndex } from '@/types/unit/ChassisIndex';

import { AppIcon } from '@/components/ui/AppIcon';
import { TechBaseBadge, WeightClassBadge } from '@/components/ui/Badge';
import { Button, PaginationButtons } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { type DataColumn, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Input';
import { SearchField } from '@/components/ui/SearchField';
import { searchChassisIndex } from '@/services/units/chassis/chassisIndex';
import { TechBase } from '@/types/enums/TechBase';
import { MECH_WEIGHT_CLASSES } from '@/types/enums/WeightClass';

import { ITEMS_PER_PAGE as PAGE_SIZE } from '../units/units.constants';

/** Variants of one chassis can differ, so a cell may hold several values. */
const COLUMNS: readonly DataColumn<IChassisEntry>[] = [
  {
    key: 'name',
    header: 'Chassis',
    rowHeader: true,
    lead: true,
    cell: ({ id, name, aliases }) => (
      <span className="flex flex-wrap items-center gap-x-2">
        <Link
          prefetch={false}
          href={{ pathname: '/compendium/chassis', query: { chassis: id } }}
          shallow
          className="text-text-theme-primary hover:text-accent flex items-center text-sm font-medium transition-colors pointer-coarse:min-h-11"
        >
          {name}
        </Link>
        {aliases.length > 0 && (
          <span className="text-accent font-normal">{aliases.join(' · ')}</span>
        )}
      </span>
    ),
  },
  {
    key: 'weight',
    header: 'Weight',
    numeric: true,
    className: 'whitespace-nowrap',
    mark: <AppIcon name="weight" size="inline" />,
    cell: ({ weights }) => `${weights.join(' / ')} t`,
  },
  {
    key: 'weightClass',
    header: 'Class',
    cell: ({ weightClasses }) => (
      <span className="flex flex-wrap gap-1">
        {weightClasses.map((value) => (
          <WeightClassBadge key={value} weightClass={value} />
        ))}
      </span>
    ),
  },
  {
    key: 'techBase',
    header: 'Tech',
    cell: ({ techBases }) => (
      <span className="flex flex-wrap gap-1">
        {techBases.map((base) => (
          <TechBaseBadge
            key={base}
            techBase={base === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE}
            isMixedTech={base === 'MIXED' || undefined}
          />
        ))}
      </span>
    ),
  },
  {
    key: 'variants',
    header: 'Variants',
    mark: 'Variants',
    lead: true,
    numeric: true,
    // On a phone it stands right, as the Battle Value of the unit list does.
    className: 'w-20 whitespace-nowrap @max-[34rem]:ml-auto',
    cell: ({ variants }) => variants.length,
  },
];

export function ChassisBrowser({
  index,
}: {
  index: IChassisIndex;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const [weightClass, setWeightClass] = useState('');
  const [page, setPage] = useState(1);
  const filtered = searchChassisIndex(index.chassis, query, weightClass);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const found = useRef<HTMLParagraphElement>(null);
  const clearFilters = () => {
    setQuery('');
    setWeightClass('');
    setPage(1);
    // The button goes away; the keyboard goes on from the line below it.
    found.current?.focus();
  };

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <SearchField
            label="Search Chassis"
            placeholder="Name, alternate name, or variant…"
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
          />
        </div>
        <div className="sm:w-48">
          <Select
            aria-label="Weight Class"
            value={weightClass}
            onChange={(event) => {
              setWeightClass(event.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Classes' },
              ...MECH_WEIGHT_CLASSES.map((value) => ({
                value,
                label: value,
              })),
            ]}
          />
        </div>
        {(query || weightClass) && (
          <Button onClick={clearFilters}>Clear Filters</Button>
        )}
      </div>
      <p
        ref={found}
        tabIndex={-1}
        role="status"
        className="text-text-theme-secondary mb-4 w-fit text-sm"
      >
        {filtered.length} chassis found
        {!query && !weightClass
          ? ` · ${index.totalVariants.toLocaleString()} variants`
          : ''}
      </p>
      {visible.length === 0 ? (
        <EmptyState
          title="No chassis match these filters."
          message="Try another name or clear the filters."
        />
      ) : (
        <Card variant="dark" className="mb-6 overflow-hidden">
          <DataTable
            label="Chassis"
            columns={COLUMNS}
            rows={visible}
            rowKey={({ id }) => id}
            lines
          />
        </Card>
      )}
      {totalPages > 1 && (
        <nav aria-label="Chassis pages">
          <PaginationButtons
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </nav>
      )}
    </>
  );
}
