/** Finds a star system by typing part of its name, the most populous first. */
import React, { useMemo } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { NameSearch } from './NameSearch';

interface StarSystemSearchProps {
  readonly label: string;
  readonly systems: readonly IStarSystem[];
  readonly selected?: IStarSystem;
  readonly onSelect: (id: string) => void;
  /** What stands in the empty field; else how to use it. */
  readonly placeholder?: string;
  readonly icon?: AppIconName;
  /** What to say while no system can be found. */
  readonly noMatch?: string;
}

export function StarSystemSearch({
  label,
  systems,
  selected,
  onSelect,
  placeholder = "Type a system's name",
  icon,
  noMatch = 'No system has that name.',
}: StarSystemSearchProps): React.ReactElement {
  const items = useMemo(
    () =>
      systems.map(({ id, name, otherNames, faction, color, population }) => ({
        id,
        name,
        otherNames,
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
      placeholder={placeholder}
      icon={icon}
      noMatch={noMatch}
      testId="starmap-destination-search"
    />
  );
}
