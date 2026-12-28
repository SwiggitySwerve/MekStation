import { useMemo, useState } from 'react';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  filterCatalog,
  type TonnageFilter,
} from '@/components/gameplay/UnitPicker.catalog';
import {
  CatalogControls,
  CatalogResults,
  useCanonicalUnitCatalog,
} from '@/components/gameplay/UnitPicker.parts';
import { CANONICAL_LIBRARY_SOURCE_VERSION } from '@/lib/game-plugin/mekstationGamePlugin';
import { formatUnitReference } from '@/types/unit/UnitIndex';

import type { RosterStepProps } from './CreateCampaignPage.types';

const TITLE = 'Campaign Roster';

/**
 * Published units for the new roster: the battle setup's catalog search over
 * every family a campaign can field. No slot limit, and each press adds another
 * copy.
 */
export function CatalogSection({
  latestYear,
  onAdd,
}: {
  /** Units built after this year are not offered. */
  latestYear: number;
  onAdd: RosterStepProps['onAddTemplateUnit'];
}): React.ReactElement {
  const [family, setFamily] = useState<UnitFamily>('battlemechs');
  const [searchQuery, setSearchQuery] = useState('');
  const [tonnageFilter, setTonnageFilter] = useState<TonnageFilter>('all');
  const { catalog, isLoading, loadError } = useCanonicalUnitCatalog(family);
  const filteredCatalog = useMemo(
    () =>
      filterCatalog({
        catalog: catalog.filter(({ year = 0 }) => year <= latestYear),
        selectedUnits: [],
        searchQuery,
        tonnageFilter,
      }),
    [catalog, latestYear, searchQuery, tonnageFilter],
  );

  return (
    <div>
      <h3 className="text-text-theme-primary mb-2 text-sm font-semibold">
        Unit Catalog
      </h3>
      <CatalogControls
        family={family}
        setFamily={setFamily}
        side="player"
        title={TITLE}
        searchQuery={searchQuery}
        tonnageFilter={tonnageFilter}
        setSearchQuery={setSearchQuery}
        setTonnageFilter={setTonnageFilter}
      />
      <CatalogResults
        side="player"
        title={TITLE}
        isLoading={isLoading}
        loadError={loadError}
        filteredCatalog={filteredCatalog}
        onAdd={({ unitId, tonnage }) => {
          // The roster names a unit without the picker's family suffix.
          const entry = catalog.find(
            (one) => formatUnitReference(one.id, one.family) === unitId,
          )!;
          onAdd(
            `${entry.chassis} ${entry.variant}`.trim(),
            tonnage,
            unitId,
            'canonical',
            CANONICAL_LIBRARY_SOURCE_VERSION,
            entry.year,
          );
        }}
      />
    </div>
  );
}
