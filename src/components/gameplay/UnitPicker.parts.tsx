import { useEffect, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/core/types';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import {
  Checkbox,
  LoadingState,
  Notice,
  SearchField,
  Select,
} from '@/components/ui';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  isSkirmishFamily,
  SKIRMISH_UNIT_FAMILIES,
} from '@/types/unit/CombatUnitFamily';
import {
  formatUnitReference,
  isUnitFamily,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { plural } from '@/utils/formatting/plural';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { fullChassis } from '@/utils/unit/composeUnitName';

import { stockModel } from './miniatureAssets/catalog';
import { ModelThumbnail } from './miniatureAssets/ModelThumbnail';
import { useMiniatureChoices } from './miniatureAssets/preferences';
import { SmallUnitLine } from './smallUnitLine';
import {
  bodyForRow,
  CATALOG_RESULT_LIMIT,
  toSelection,
  type ICatalogFilterResult,
  type TonnageFilter,
} from './UnitPicker.catalog';

const FAMILY_LABELS = {
  battlemechs: 'BattleMechs',
  vehicles: 'Vehicles',
  aerospace: 'Aerospace',
  infantry: 'Infantry',
  battlearmor: 'Battle Armor',
  protomechs: 'ProtoMechs',
};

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
  /** Absent where only one family can be chosen. */
  readonly setFamily?: (family: UnitFamily) => void;
  readonly side: 'player' | 'opponent';
  readonly title: string;
  readonly sandbox?: boolean;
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
  replacing,
  onAdd,
  ...controls
}: ICatalogControls & {
  readonly modelsOnly: boolean;
  readonly setModelsOnly: (value: boolean) => void;
  readonly setPage: (value: number) => void;
  readonly isLoading: boolean;
  readonly loadError: string | null;
  readonly filteredCatalog: ICatalogFilterResult;
  readonly remainingSlots?: number;
  readonly isFull: boolean;
  readonly maxUnits: number;
  /** Whether the next unit takes the place of a chosen one. */
  readonly replacing?: boolean;
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  const { family, side, title, sandbox } = controls;
  if (isFull) {
    return (
      <RosterFullMessage side={side} maxUnits={maxUnits} sandbox={sandbox} />
    );
  }

  return (
    <div className="border-edge-box border-t pt-4">
      <CatalogControls {...controls} />
      {family === 'battlemechs' && (
        <Checkbox
          label="3D Models Only"
          className="mb-2"
          checked={modelsOnly}
          onChange={setModelsOnly}
        />
      )}
      <CatalogResults
        setPage={modelsOnly && family === 'battlemechs' ? setPage : undefined}
        side={side}
        title={title}
        plain={sandbox}
        replacing={replacing}
        isLoading={isLoading}
        loadError={loadError}
        filteredCatalog={filteredCatalog}
        remainingSlots={remainingSlots}
        onAdd={onAdd}
      />
    </div>
  );
}

export function CatalogControls({
  family,
  setFamily,
  side,
  title,
  searchQuery,
  tonnageFilter,
  setSearchQuery,
  setTonnageFilter,
  sandbox,
}: ICatalogControls): React.ReactElement {
  return (
    <div
      className={
        sandbox
          ? // One row on a wide screen, whatever the family offers.
            'mb-3 flex flex-col gap-2 xl:flex-row xl:flex-wrap xl:[&>*]:min-w-0 xl:[&>*]:flex-1 xl:[&>:has(input)]:grow-[2]'
          : 'mb-3 grid grid-cols-1 gap-2 md:grid-cols-2'
      }
    >
      {setFamily && (
        <>
          <div className="md:col-span-2">
            <Select
              variant="compact"
              value={family}
              aria-label={`Unit family for ${title}`}
              onChange={(event) => {
                const value = event.target.value;
                if (isUnitFamily(value) && isSkirmishFamily(value))
                  setFamily(value);
              }}
              options={SKIRMISH_UNIT_FAMILIES.map((value) => ({
                value,
                label: FAMILY_LABELS[value],
              }))}
            />
          </div>
          {sandbox && family === 'aerospace' && (
            <p className="text-text-theme-muted text-xs xl:order-last xl:basis-full!">
              Capital ships are read-only.
            </p>
          )}
        </>
      )}
      <SearchField
        variant="compact"
        label={`Search units for ${title}`}
        placeholder="Search by chassis or variant"
        value={searchQuery}
        onChange={setSearchQuery}
        data-testid={`${side}-search-input`}
      />
      {/* Platoons and squads have no weight band to filter by, and every
          ProtoMech is light. */}
      {!infantryKind({ unitType: family }) && family !== 'protomechs' && (
        <Select
          variant="compact"
          value={tonnageFilter}
          onChange={(event) =>
            setTonnageFilter(event.target.value as TonnageFilter)
          }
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
        </Select>
      )}
    </div>
  );
}

export function CatalogResults({
  action = 'Add',
  disabled,
  plain,
  replacing,
  setPage,
  side,
  title,
  isLoading,
  loadError,
  filteredCatalog,
  remainingSlots,
  onAdd,
}: {
  /** What pressing a unit does, in one word. */
  readonly action?: string;
  readonly disabled?: boolean;
  /** The rows' own words in ordinary text, with no frame inside a row. */
  readonly plain?: boolean;
  /** The rows then say so instead of `action`. */
  readonly replacing?: boolean;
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
    return <LoadingState message="Loading catalog…" />;
  }

  if (loadError) {
    return (
      <Notice data-testid={`${side}-catalog-error`}>
        Catalog error: {loadError}
      </Notice>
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
        {plain
          ? 'No units match. Clear the search or choose another weight.'
          : 'No units match the current filter.'}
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
            : `${title} available units (${plural(remainingSlots, 'slot')} open)`
        }
      >
        {entries.map((entry) => (
          <CatalogUnitRow
            key={formatUnitReference(entry.id, entry.family)}
            side={side}
            entry={entry}
            action={replacing ? 'Replace' : action}
            label={replacing ? 'Replace With' : action}
            choice={choices.get(entry.id)}
            disabled={disabled}
            plain={plain}
            onAdd={onAdd}
          />
        ))}
      </ul>
    </>
  );
}

function CatalogUnitRow({
  action,
  label,
  choice,
  disabled,
  plain,
  side,
  entry,
  onAdd,
}: {
  readonly side: 'player' | 'opponent';
  readonly entry: IUnitIndexEntry;
  readonly action: string;
  /** The act as a screen reader says it, before the unit's name. */
  readonly label: string;
  readonly choice?: string;
  readonly disabled?: boolean;
  readonly plain?: boolean;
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
        className="bg-surface-base border-edge-press hover:bg-surface-raised rounded-control flex w-full items-center justify-between border px-3 py-2 text-left text-sm transition-colors pointer-coarse:min-h-11"
        data-testid={`${side}-catalog-${formatUnitReference(entry.id, entry.family)}`}
        aria-label={`${label} ${entry.chassis} ${entry.variant}`}
      >
        {asset && (
          <ModelThumbnail asset={asset} className="mr-2 size-12 shrink-0" />
        )}
        <span className="min-w-0 flex-1">
          <span className="text-text-theme-primary font-normal">
            {fullChassis(entry)}{' '}
            {/* Its last letter may be all that tells two variants apart. */}
            <span className="whitespace-nowrap">{entry.variant}</span>
          </span>
          <span
            data-unit-facts
            className={`text-text-theme-muted ml-2 text-xs ${plain ? 'max-md:ml-0 max-md:block' : ''}`}
          >
            <SmallUnitLine
              reference={formatUnitReference(entry.id, entry.family)}
              fallback={`${entry.tonnage}T`}
            />
            {entry.bv ? (
              <>
                {' · '}
                <span className="whitespace-nowrap">
                  {entry.bv.toLocaleString()} BV
                </span>
              </>
            ) : null}
          </span>
        </span>
        <span
          className={`flex shrink-0 items-center gap-2 text-xs ${plain ? 'text-text-theme-primary' : 'text-text-theme-muted'}`}
        >
          {available && (
            <span
              className={`text-cyan-400 ${plain ? '' : 'rounded-tag bg-cyan-400/10 px-1 py-0.5'}`}
            >
              3D
            </span>
          )}
          {action}
        </span>
      </button>
    </li>
  );
}

function RosterFullMessage({
  side,
  maxUnits,
  sandbox,
}: {
  readonly side: 'player' | 'opponent';
  readonly maxUnits: number;
  readonly sandbox?: boolean;
}): React.ReactElement {
  return (
    <p
      className="text-text-theme-muted mt-2 text-xs"
      data-testid={`${side}-roster-full-msg`}
    >
      {/* Only the sandbox can replace a unit in its place. */}
      {sandbox
        ? `All ${maxUnits} places are taken. Replace or remove a unit.`
        : `Roster full (${maxUnits} of ${maxUnits}). Remove a unit to swap.`}
    </p>
  );
}
