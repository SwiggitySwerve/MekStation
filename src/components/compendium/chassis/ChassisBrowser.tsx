import Link from 'next/link';
import { useState } from 'react';

import type { IChassisIndex } from '@/types/unit/ChassisIndex';

import { Button, PaginationButtons } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Input';
import { SearchField } from '@/components/ui/SearchField';
import { searchChassisIndex } from '@/services/units/chassis/chassisIndex';
import { MECH_WEIGHT_CLASSES } from '@/types/enums/WeightClass';

import { CHASSIS_TECH_LABELS } from './ChassisDetail';

const PAGE_SIZE = 24;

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
  const clearFilters = () => {
    setQuery('');
    setWeightClass('');
    setPage(1);
  };

  return (
    <>
      <div className="mb-4 grid items-center gap-3 sm:grid-cols-[1fr_12rem_auto]">
        <SearchField
          label="Search Chassis"
          placeholder="Name, alternate name, or variant…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
        />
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
        <Button onClick={clearFilters}>Clear Filters</Button>
      </div>
      <p role="status" className="text-text-theme-secondary mb-4 text-sm">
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
        <ul className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((chassis) => (
            <li key={chassis.id}>
              <Link
                prefetch={false}
                href={{
                  pathname: '/compendium/chassis',
                  query: { chassis: chassis.id },
                }}
                shallow
                className="border-border-theme-subtle bg-surface-base/50 hover:border-accent focus-visible:ring-accent block h-full rounded-xl border p-5 focus-visible:ring-2"
                aria-label={`View ${chassis.name} chassis`}
              >
                <h2 className="text-text-theme-primary text-lg font-semibold">
                  {chassis.name}
                </h2>
                {chassis.aliases.length > 0 && (
                  <p className="text-accent mt-1 text-sm">
                    {chassis.aliases.join(' · ')}
                  </p>
                )}
                <p className="text-text-theme-secondary mt-3 text-sm">
                  {chassis.weights.join(' / ')} t ·{' '}
                  {chassis.weightClasses.join(' / ')}
                </p>
                <p className="text-text-theme-secondary mt-1 text-sm">
                  {chassis.variants.length}{' '}
                  {chassis.variants.length === 1 ? 'variant' : 'variants'} ·{' '}
                  {chassis.techBases
                    .map((base) => CHASSIS_TECH_LABELS[base])
                    .join(' / ')}
                </p>
              </Link>
            </li>
          ))}
        </ul>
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
