import { useEffect, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/core/types';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  formatUnitReference,
  isUnitFamily,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import {
  isSkirmishFamily,
  SKIRMISH_UNIT_FAMILIES,
} from '@/utils/gameplay/preBattleSessionBuilder';

import { stockModel } from './miniatureAssets/catalog';
import {
  bodyForRow,
  CATALOG_RESULT_LIMIT,
  toSelection,
  type ICatalogFilterResult,
  type TonnageFilter,
} from './UnitPicker.catalog';

export {
  CATALOG_RESULT_LIMIT,
  filterCatalog,
  type TonnageFilter,
} from './UnitPicker.catalog';
import { ModelThumbnail } from './miniatureAssets/ModelThumbnail';
import { useMiniatureChoices } from './miniatureAssets/preferences';
import { SmallUnitLine } from './smallUnitLine';

const FAMILY_LABELS = {
  battlemechs: 'BattleMechs',
  vehicles: 'Vehicles',
  aerospace: 'Aerospace',
  infantry: 'Infantry',
  battlearmor: 'Battle Armor',
  protomechs: 'ProtoMechs',
};

/** Picker families no battle accepts yet, read from the combat gate. */
function unavailableFamilies(): string {
  const names = Object.entries(FAMILY_LABELS)
    .filter(([family]) => isUnitFamily(family) && !isSkirmishFamily(family))
    .map(([, label]) => label);
  return names.length > 0
    ? ` ${names.join(', ')}: not available for combat.`
    : '';
}

interface IUnitCatalogState {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly isLoading: boolean;
  readonly loadError: string | null;
}

export function useCanonicalUnitCatalog(
  family: UnitFamily = 'battlemechs',
): IUnitCatalogState {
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

interface ICatalogControls {
  readonly family: UnitFamily;
  readonly setFamily: (family: UnitFamily) => void;
  readonly side: 'player' | 'opponent';
  readonly title: string;
  readonly searchQuery: string;
  readonly tonnageFilter: TonnageFilter;
  readonly setSearchQuery: (value: string) => void;
  readonly setTonnageFilter: (value: TonnageFilter) => void;
}

export function CatalogPicker({
  modelsOnly,
  setModelsOnly,
  setPage,
  isLoading,
  loadError,
  filteredCatalog,
  remainingSlots,
  isFull,
  maxUnits,
  onAdd,
  ...controls
}: ICatalogControls & {
  readonly modelsOnly: boolean;
  readonly setModelsOnly: (value: boolean) => void;
  readonly setPage: (value: number) => void;
  readonly isLoading: boolean;
  readonly loadError: string | null;
  readonly filteredCatalog: ICatalogFilterResult;
  readonly remainingSlots: number;
  readonly isFull: boolean;
  readonly maxUnits: number;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  const { family, side, title } = controls;
  if (isFull) {
    return <RosterFullMessage side={side} maxUnits={maxUnits} />;
  }

  return (
    <div className="border-border-theme-subtle border-t pt-4">
      <CatalogControls {...controls} />
      {family === 'battlemechs' && (
        <label className="text-text-theme-secondary mb-2 flex min-h-10 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-accent size-4"
            checked={modelsOnly}
            onChange={(event) => setModelsOnly(event.currentTarget.checked)}
          />
          3D models only
        </label>
      )}
      <CatalogResults
        setPage={modelsOnly && family === 'battlemechs' ? setPage : undefined}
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
}: ICatalogControls): React.ReactElement {
  return (
    <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-2">
      <select
        value={family}
        aria-label={`Unit family for ${title}`}
        className="bg-surface-theme border-border-theme text-text-theme-primary min-h-11 rounded border px-2 py-1 text-sm"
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
        Capital ships are read-only.{unavailableFamilies()}
      </p>
      <input
        type="text"
        placeholder="Search by chassis or variant"
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
        className="bg-surface-theme border-border-theme text-text-theme-primary rounded border px-2 py-1 text-sm"
        data-testid={`${side}-search-input`}
        aria-label={`Search units for ${title}`}
      />
      {/* Platoons and squads have no weight band to filter by. */}
      {!infantryKind({ unitType: family }) && (
        <select
          value={tonnageFilter}
          onChange={(event) =>
            setTonnageFilter(event.target.value as TonnageFilter)
          }
          className="bg-surface-theme border-border-theme text-text-theme-primary rounded border px-2 py-1 text-sm"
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
      )}
    </div>
  );
}

export function CatalogResults({
  disabled,
  setPage,
  side,
  title,
  isLoading,
  loadError,
  filteredCatalog,
  remainingSlots,
  onAdd,
}: {
  readonly disabled?: boolean;
  readonly setPage?: (value: number) => void;
  readonly side: 'player' | 'opponent';
  readonly title: string;
  readonly isLoading: boolean;
  readonly loadError: string | null;
  readonly filteredCatalog: ICatalogFilterResult;
  readonly remainingSlots?: number;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  const choices = useMiniatureChoices();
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

  const { entries, total, page } = filteredCatalog;
  const start = page * CATALOG_RESULT_LIMIT;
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
      {total > entries.length &&
        (setPage ? (
          <div className="text-text-theme-secondary mb-2 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              className="min-h-11 px-2 disabled:opacity-40"
              disabled={!page}
              aria-label={'Previous units for ' + title}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span aria-live="polite">
              {start + 1}–{start + entries.length} of {total} units
            </span>
            <button
              type="button"
              className="min-h-11 px-2 disabled:opacity-40"
              disabled={start + entries.length >= total}
              aria-label={'Next units for ' + title}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        ) : (
          <p
            className="text-text-theme-muted mb-2 text-xs"
            data-testid={`${side}-catalog-truncated`}
          >
            Showing first {entries.length} of {total} matching units. Refine the
            search or weight filter to see the rest.
          </p>
        ))}
      <ul
        key={page}
        className="max-h-64 space-y-1 overflow-y-auto"
        data-testid={`${side}-catalog-list`}
        aria-label={
          remainingSlots === undefined
            ? title + ' available units'
            : `${title} available units (${remainingSlots} slot(s) open)`
        }
      >
        {entries.map((entry) => (
          <CatalogUnitRow
            key={formatUnitReference(entry.id, entry.family)}
            side={side}
            entry={entry}
            choice={choices.get(entry.id)}
            disabled={disabled}
            onAdd={onAdd}
          />
        ))}
      </ul>
    </>
  );
}

function CatalogUnitRow({
  choice,
  disabled,
  side,
  entry,
  onAdd,
}: {
  readonly side: 'player' | 'opponent';
  readonly entry: IUnitIndexEntry;
  readonly choice?: string;
  readonly disabled?: boolean;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  const available = bodyForRow(entry);
  const asset = available && stockModel(entry.id, choice);
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onAdd(toSelection(entry))}
        className="bg-surface-theme border-border-theme-subtle hover:bg-surface-raised flex w-full items-center justify-between rounded border px-3 py-2 text-left text-sm transition-colors"
        data-testid={`${side}-catalog-${formatUnitReference(entry.id, entry.family)}`}
        aria-label={`Add ${entry.chassis} ${entry.variant}`}
      >
        {asset && (
          <ModelThumbnail asset={asset} className="mr-2 size-12 shrink-0" />
        )}
        <span className="min-w-0 flex-1">
          <span className="text-text-theme-primary font-medium">
            {entry.chassis} {entry.variant}
          </span>
          <span className="text-text-theme-muted ml-2 text-xs">
            <SmallUnitLine
              reference={formatUnitReference(entry.id, entry.family)}
              fallback={`${entry.tonnage}T`}
            />
            {entry.bv ? ` · ${entry.bv.toLocaleString()} BV` : ''}
          </span>
        </span>
        <span className="text-text-theme-muted flex shrink-0 items-center gap-2 text-xs">
          {available && (
            <span className="rounded border border-cyan-400/30 px-1 py-0.5 text-cyan-400">
              3D
            </span>
          )}
          Add
        </span>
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
