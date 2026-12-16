import { useEffect, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/common/types';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { mapWeightClass } from '@/components/gameplay/pages/forces/detail/ForceDetailPage.utils';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  formatUnitReference,
  isUnitFamily,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { isVehicleUnitType } from '@/utils/construction/vehicle/weightClass';
import {
  isSkirmishFamily,
  SKIRMISH_UNIT_FAMILIES,
} from '@/utils/gameplay/preBattleSessionBuilder';

const FAMILY_LABELS = {
  battlemechs: 'BattleMechs',
  vehicles: 'Vehicles',
  aerospace: 'Aerospace',
};

export type TonnageFilter = 'all' | 'light' | 'medium' | 'heavy' | 'assault';

interface UnitCatalogState {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly isLoading: boolean;
  readonly loadError: string | null;
}

const TONNAGE_FILTERS: Record<TonnageFilter, (tonnage: number) => boolean> = {
  all: () => true,
  light: (tonnage) => tonnage <= 35,
  medium: (tonnage) => tonnage > 35 && tonnage <= 55,
  heavy: (tonnage) => tonnage > 55 && tonnage <= 75,
  assault: (tonnage) => tonnage > 75,
};

/**
 * Vehicles filter by their index class, which the index mapper takes from the
 * vehicle owner (3.2.9; support size needs the motion type the row carries).
 * Other units keep the Mek tonnage bands.
 */
function matchesTonnageFilter(
  entry: IUnitIndexEntry,
  filter: TonnageFilter,
): boolean {
  if (filter === 'all' || !isVehicleUnitType(entry.unitType)) {
    return TONNAGE_FILTERS[filter](entry.tonnage);
  }
  return mapWeightClass(entry.weightClass).toLowerCase() === filter;
}

export function useCanonicalUnitCatalog(
  family: UnitFamily = 'battlemechs',
): UnitCatalogState {
  const [catalog, setCatalog] = useState<readonly IUnitIndexEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);

    const service = getCanonicalUnitService();
    (family === 'battlemechs'
      ? service.getIndex()
      : service.getIndex({ family })
    )
      .then((index) => {
        if (cancelled) {
          return;
        }
        setCatalog(index);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load unit catalog',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return (): void => {
      cancelled = true;
    };
  }, [family]);

  return { catalog, isLoading, loadError };
}

export function toSelection(entry: IUnitIndexEntry): ISkirmishUnitSelection {
  const designation = `${entry.chassis} ${entry.variant}`.trim();
  return {
    unitId: formatUnitReference(entry.id, entry.family),
    designation:
      entry.family && entry.family !== 'battlemechs'
        ? `${designation} (${entry.family})`
        : designation,
    tonnage: entry.tonnage,
    bv: entry.bv ?? 0,
    pilot: null,
  };
}

/** Most catalog matches the picker lists at once. */
export const CATALOG_RESULT_LIMIT = 50;

/** The first {@link CATALOG_RESULT_LIMIT} matches, plus how many matched. */
export interface ICatalogFilterResult {
  readonly entries: readonly IUnitIndexEntry[];
  readonly total: number;
}

export function filterCatalog({
  catalog,
  selectedUnits,
  searchQuery,
  tonnageFilter,
}: {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly selectedUnits: readonly ISkirmishUnitSelection[];
  readonly searchQuery: string;
  readonly tonnageFilter: TonnageFilter;
}): ICatalogFilterResult {
  const selectedIds = new Set(selectedUnits.map((unit) => unit.unitId));
  const query = searchQuery.trim().toLowerCase();

  const matches = catalog
    .filter((entry) => isSkirmishFamily(entry.family))
    .filter(
      (entry) => !selectedIds.has(formatUnitReference(entry.id, entry.family)),
    )
    .filter((entry) => matchesSearch(entry, query))
    .filter((entry) => matchesTonnageFilter(entry, tonnageFilter));
  return {
    entries: matches.slice(0, CATALOG_RESULT_LIMIT),
    total: matches.length,
  };
}

export function CatalogPicker({
  family,
  setFamily,
  side,
  title,
  searchQuery,
  tonnageFilter,
  isLoading,
  loadError,
  filteredCatalog,
  remainingSlots,
  isFull,
  maxUnits,
  setSearchQuery,
  setTonnageFilter,
  onAdd,
}: {
  readonly family: UnitFamily;
  readonly setFamily: (family: UnitFamily) => void;
  readonly side: 'player' | 'opponent';
  readonly title: string;
  readonly searchQuery: string;
  readonly tonnageFilter: TonnageFilter;
  readonly isLoading: boolean;
  readonly loadError: string | null;
  readonly filteredCatalog: ICatalogFilterResult;
  readonly remainingSlots: number;
  readonly isFull: boolean;
  readonly maxUnits: number;
  readonly setSearchQuery: (value: string) => void;
  readonly setTonnageFilter: (value: TonnageFilter) => void;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  if (isFull) {
    return <RosterFullMessage side={side} maxUnits={maxUnits} />;
  }

  return (
    <div className="border-border-theme-subtle border-t pt-4">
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
      <CatalogResults
        side={side}
        title={title}
        isLoading={isLoading}
        loadError={loadError}
        filteredCatalog={filteredCatalog}
        remainingSlots={remainingSlots}
        onAdd={onAdd}
      />
    </div>
  );
}

function CatalogControls({
  family,
  setFamily,
  side,
  title,
  searchQuery,
  tonnageFilter,
  setSearchQuery,
  setTonnageFilter,
}: {
  readonly family: UnitFamily;
  readonly setFamily: (family: UnitFamily) => void;
  readonly side: 'player' | 'opponent';
  readonly title: string;
  readonly searchQuery: string;
  readonly tonnageFilter: TonnageFilter;
  readonly setSearchQuery: (value: string) => void;
  readonly setTonnageFilter: (value: TonnageFilter) => void;
}): React.ReactElement {
  return (
    <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-2">
      <select
        value={family}
        aria-label={`Unit family for ${title}`}
        className="bg-surface-theme text-text-theme-primary border-border-theme min-h-11 rounded border px-2 py-1 text-sm"
        onChange={(event) => {
          const value = event.target.value;
          if (isUnitFamily(value) && isSkirmishFamily(value)) setFamily(value);
        }}
      >
        {SKIRMISH_UNIT_FAMILIES.map((value) => (
          <option key={value} value={value}>
            {FAMILY_LABELS[value]}
          </option>
        ))}
      </select>
      <p className="text-text-theme-muted text-xs">
        Capital ships are read-only. Battle Armor, infantry and ProtoMechs are
        not available for combat.
      </p>
      <input
        type="text"
        placeholder="Search by chassis or variant"
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
        className="bg-surface-theme text-text-theme-primary border-border-theme rounded border px-2 py-1 text-sm"
        data-testid={`${side}-search-input`}
        aria-label={`Search units for ${title}`}
      />
      <select
        value={tonnageFilter}
        onChange={(event) =>
          setTonnageFilter(event.target.value as TonnageFilter)
        }
        className="bg-surface-theme text-text-theme-primary border-border-theme rounded border px-2 py-1 text-sm"
        data-testid={`${side}-tonnage-filter`}
        aria-label={`Filter by weight class for ${title}`}
      >
        <option value="all">All weights</option>
        {/* Mek tonnage ranges; vehicles size by type and motion (3.2.9). */}
        <option value="light">
          Light{family === 'vehicles' ? '' : ' (≤35T)'}
        </option>
        <option value="medium">
          Medium{family === 'vehicles' ? '' : ' (36–55T)'}
        </option>
        <option value="heavy">
          Heavy{family === 'vehicles' ? '' : ' (56–75T)'}
        </option>
        <option value="assault">
          Assault{family === 'vehicles' ? '' : ' (76T+)'}
        </option>
      </select>
    </div>
  );
}

function CatalogResults({
  side,
  title,
  isLoading,
  loadError,
  filteredCatalog,
  remainingSlots,
  onAdd,
}: {
  readonly side: 'player' | 'opponent';
  readonly title: string;
  readonly isLoading: boolean;
  readonly loadError: string | null;
  readonly filteredCatalog: ICatalogFilterResult;
  readonly remainingSlots: number;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  if (isLoading) {
    return <p className="text-text-theme-muted text-sm">Loading catalog…</p>;
  }

  if (loadError) {
    return (
      <p
        className="text-sm text-amber-400"
        data-testid={`${side}-catalog-error`}
      >
        Catalog error: {loadError}
      </p>
    );
  }

  const { entries, total } = filteredCatalog;
  if (entries.length === 0) {
    return (
      <p
        className="text-text-theme-muted text-sm"
        data-testid={`${side}-no-results`}
      >
        No units match the current filter.
      </p>
    );
  }

  return (
    <>
      {total > entries.length && (
        <p
          className="text-text-theme-muted mb-2 text-xs"
          data-testid={`${side}-catalog-truncated`}
        >
          Showing first {entries.length} of {total} matching units. Refine the
          search or weight filter to see the rest.
        </p>
      )}
      <ul
        className="max-h-64 space-y-1 overflow-y-auto"
        data-testid={`${side}-catalog-list`}
        aria-label={`${title} available units (${remainingSlots} slot(s) open)`}
      >
        {entries.map((entry) => (
          <CatalogUnitRow
            key={formatUnitReference(entry.id, entry.family)}
            side={side}
            entry={entry}
            onAdd={onAdd}
          />
        ))}
      </ul>
    </>
  );
}

function CatalogUnitRow({
  side,
  entry,
  onAdd,
}: {
  readonly side: 'player' | 'opponent';
  readonly entry: IUnitIndexEntry;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  return (
    <li>
      <button
        type="button"
        onClick={() => onAdd(toSelection(entry))}
        className="bg-surface-theme hover:bg-surface-raised border-border-theme-subtle flex w-full items-center justify-between rounded border px-3 py-2 text-left text-sm transition-colors"
        data-testid={`${side}-catalog-${formatUnitReference(entry.id, entry.family)}`}
        aria-label={`Add ${entry.chassis} ${entry.variant}`}
      >
        <span>
          <span className="text-text-theme-primary font-medium">
            {entry.chassis} {entry.variant}
          </span>
          <span className="text-text-theme-muted ml-2 text-xs">
            {entry.tonnage}T
            {entry.bv ? ` · ${entry.bv.toLocaleString()} BV` : ''}
          </span>
        </span>
        <span className="text-text-theme-muted text-xs">Add</span>
      </button>
    </li>
  );
}

function RosterFullMessage({
  side,
  maxUnits,
}: {
  readonly side: 'player' | 'opponent';
  readonly maxUnits: number;
}): React.ReactElement {
  return (
    <p
      className="text-text-theme-muted mt-2 text-xs"
      data-testid={`${side}-roster-full-msg`}
    >
      Roster full ({maxUnits} of {maxUnits}). Remove a unit to swap.
    </p>
  );
}

function matchesSearch(entry: IUnitIndexEntry, query: string): boolean {
  if (!query) return true;
  return (
    entry.name.toLowerCase().includes(query) ||
    entry.chassis.toLowerCase().includes(query) ||
    entry.variant.toLowerCase().includes(query)
  );
}
