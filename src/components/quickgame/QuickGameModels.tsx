/**
 * Share the skirmish catalog, search and page controls. The clicked design
 * is adapted from its full record before it can enter a Quick Game.
 */
import { useMemo, useState } from 'react';

import { filterCatalog } from '@/components/gameplay/UnitPicker.catalog';
import {
  CatalogResults,
  useCanonicalUnitCatalog,
} from '@/components/gameplay/UnitPicker.parts';
import { Input } from '@/components/ui';

export function QuickGameModels({
  onAdd,
  pending,
}: {
  readonly onAdd: (id: string) => void;
  readonly pending: boolean;
}): React.ReactElement {
  const { catalog, isLoading, loadError } =
    useCanonicalUnitCatalog('battlemechs');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const matches = useMemo(
    () =>
      filterCatalog({
        catalog,
        searchQuery: query,
        selectedUnits: [],
        tonnageFilter: 'all',
        modelsOnly: true,
        page,
      }),
    [catalog, query, page],
  );
  return (
    <div className="space-y-2 p-4">
      <Input
        type="search"
        aria-label="Search 3D units"
        placeholder="Search chassis or variant"
        value={query}
        onChange={(event) => {
          setPage(0);
          setQuery(event.currentTarget.value);
        }}
      />
      <CatalogResults
        side="player"
        title="Quick Game"
        disabled={pending}
        setPage={setPage}
        filteredCatalog={matches}
        isLoading={isLoading}
        loadError={loadError}
        onAdd={(unit) => onAdd(unit.unitId)}
      />
    </div>
  );
}
