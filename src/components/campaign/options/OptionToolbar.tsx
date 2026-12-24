/** The search field and the three filters of the Options page. */
import React from 'react';

import { SearchField, Select } from '@/components/ui';

import type { IOptionFilters } from './optionFilters';

const SHOW = [
  { value: 'all', label: 'All Settings' },
  { value: 'changed', label: 'Changed From Default' },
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
  const set = (part: Partial<Record<keyof IOptionFilters, string>>): void =>
    onChange({ ...filters, ...part } as IOptionFilters);
  return (
    <div className="space-y-2">
      <SearchField
        label="Search options"
        value={filters.search}
        onChange={(search) => set({ search })}
      />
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
    </div>
  );
}
