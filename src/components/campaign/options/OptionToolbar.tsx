/** The search field of the Options page, and three filters behind a button. */
import React, { useState } from 'react';

import { FiltersButton } from '@/components/shared/FiltersButton';
import { SearchField, Select } from '@/components/ui';

import { activeFilters, type IOptionFilters } from './optionFilters';

const SHOW = [
  { value: 'all', label: 'All Settings' },
  { value: 'changed', label: 'Changed Settings' },
];
const TECH = [
  { value: '', label: 'Any Technology' },
  { value: 'innerSphere', label: 'Inner Sphere' },
  { value: 'clan', label: 'Clan' },
  { value: 'mixed', label: 'Mixed' },
];
const KIND = [
  { value: '', label: 'Units And Equipment' },
  { value: 'units', label: 'Units' },
  { value: 'equipment', label: 'Equipment' },
];

export interface OptionToolbarProps {
  readonly filters: IOptionFilters;
  readonly onChange: (filters: IOptionFilters) => void;
}

export function OptionToolbar({
  filters,
  onChange,
}: OptionToolbarProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const set = (part: Partial<Record<keyof IOptionFilters, string>>): void =>
    onChange({ ...filters, ...part } as IOptionFilters);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <SearchField
            label="Search options"
            value={filters.search}
            onChange={(search) => set({ search })}
          />
        </div>
        <FiltersButton
          open={open}
          count={activeFilters(filters)}
          onToggle={() => setOpen(!open)}
        />
      </div>
      {open && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Select
            label="Show"
            options={SHOW}
            value={filters.show}
            onChange={(event) => set({ show: event.target.value })}
          />
          <Select
            label="Technology"
            options={TECH}
            value={filters.tech}
            onChange={(event) => set({ tech: event.target.value })}
          />
          <Select
            label="Applies To"
            options={KIND}
            value={filters.kind}
            onChange={(event) => set({ kind: event.target.value })}
          />
        </div>
      )}
    </div>
  );
}
