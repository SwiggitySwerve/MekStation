/**
 * Picks one 'Mech of the catalog for a seat or a whole side, with the search
 * and the list the encounter and Quick Game screens use.
 */
import { useMemo, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/core/types';

import {
  CatalogControls,
  CatalogResults,
  filterCatalog,
  type TonnageFilter,
} from '@/components/gameplay/UnitPicker.parts';
import { Dialog } from '@/components/ui';

export interface IMechCatalog {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly isLoading: boolean;
  readonly loadError: string | null;
}

export function MechPickerDialog({
  title,
  side,
  mechs: { catalog, isLoading, loadError },
  onPick,
  onClose,
}: {
  /** Whose 'Mech it is, such as "Alpha 1 'Mech". */
  readonly title: string;
  readonly side: 'player' | 'opponent';
  readonly mechs: IMechCatalog;
  readonly onPick: (unitRef: string) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [tonnageFilter, setTonnageFilter] = useState<TonnageFilter>('all');
  const matches = useMemo(
    () =>
      filterCatalog({
        catalog,
        selectedUnits: [],
        searchQuery,
        tonnageFilter,
        modelsOnly: false,
      }),
    [catalog, searchQuery, tonnageFilter],
  );
  return (
    <Dialog
      isOpen
      title={title}
      onClose={onClose}
      className="mx-4 w-full max-w-2xl"
    >
      <CatalogControls
        family="battlemechs"
        side={side}
        title={title}
        searchQuery={searchQuery}
        tonnageFilter={tonnageFilter}
        setSearchQuery={setSearchQuery}
        setTonnageFilter={setTonnageFilter}
      />
      <CatalogResults
        side={side}
        title={title}
        action="Choose"
        isLoading={isLoading}
        loadError={loadError}
        filteredCatalog={matches}
        onAdd={({ unitId }) => onPick(unitId)}
      />
    </Dialog>
  );
}
