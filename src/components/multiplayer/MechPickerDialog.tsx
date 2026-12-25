/**
 * Picks one unit for a seat or a whole side, of any family a battle fields,
 * with the family choice, search and list the encounter screens use.
 */
import { useMemo, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/core/types';

import {
  filterCatalog,
  type TonnageFilter,
} from '@/components/gameplay/UnitPicker.catalog';
import {
  CatalogControls,
  CatalogResults,
} from '@/components/gameplay/UnitPicker.parts';
import { Dialog, Notice } from '@/components/ui';
import { type UnitFamily } from '@/types/unit/UnitIndex';

export interface IMechCatalog {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly isLoading: boolean;
  readonly loadError: string | null;
  /** The library's own designs could not be read. */
  readonly ownFailed: boolean;
}

export function MechPickerDialog({
  title,
  side,
  family,
  setFamily,
  mechs: { catalog, isLoading, loadError, ownFailed },
  onPick,
  onClose,
}: {
  /** Whose unit it is, such as "Alpha 1 Unit". */
  readonly title: string;
  readonly side: 'player' | 'opponent';
  readonly family: UnitFamily;
  readonly setFamily: (family: UnitFamily) => void;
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
        family={family}
        setFamily={setFamily}
        side={side}
        title={title}
        searchQuery={searchQuery}
        tonnageFilter={tonnageFilter}
        setSearchQuery={setSearchQuery}
        setTonnageFilter={setTonnageFilter}
      />
      {ownFailed && (
        <Notice tone="warning">Your saved designs could not be loaded.</Notice>
      )}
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
