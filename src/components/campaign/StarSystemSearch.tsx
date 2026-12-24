/** Finds a star system by typing part of its name, the most populous first. */
import React, { useMemo } from 'react';

import type { IStarSystem } from '@/types/starmap/StarSystem';

import { NameSearch } from './NameSearch';

interface StarSystemSearchProps {
  readonly label: string;
  readonly systems: readonly IStarSystem[];
  readonly selected?: IStarSystem;
  readonly onSelect: (id: string) => void;
}

export function StarSystemSearch({
  label,
  systems,
  selected,
  onSelect,
}: StarSystemSearchProps): React.ReactElement {
  const items = useMemo(
    () =>
      systems.map(({ id, name, faction, color, population }) => ({
        id,
        name,
        detail: faction,
        color,
        weight: population,
      })),
    [systems],
  );
  return (
    <NameSearch
      label={label}
      items={items}
      selected={selected}
      onSelect={onSelect}
      placeholder="Type a system's name"
      noMatch="No system has that name."
      testId="starmap-destination-search"
    />
  );
}
