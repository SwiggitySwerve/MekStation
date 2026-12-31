/**
 * UnitPicker
 *
 * Per-side unit picker for the pre-battle skirmish setup screen. Lists
 * canonical units from `CanonicalUnitService.getIndex()` and the player's
 * saved designs, supports
 * filter-by-name and tonnage range, and emits add/remove events as the
 * user fills (or empties) two slots per side.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { pickerLook } from '@/components/gameplay/forcePickerLook';
import { Badge, Button, Card } from '@/components/ui';
import { formatUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';

import {
  filterCatalog,
  sideBattleValue,
  type TonnageFilter,
} from './UnitPicker.catalog';
import { CatalogPicker, useCanonicalUnitCatalog } from './UnitPicker.parts';
import { SelectedUnitsList } from './UnitPicker.roster';
import { SkirmishSavedDesigns } from './UnitPicker.saved';

export interface UnitPickerProps {
  /** Visual identifier (Player vs Opponent) — drives accent color. */
  side: 'player' | 'opponent';
  /** Display title (e.g. "Player Force Roster"). */
  title: string;
  maxUnits: number;
  selectedUnits: readonly ISkirmishUnitSelection[];
  onAdd: (selection: ISkirmishUnitSelection) => void;
  onRemove: (unitId: string) => void;
  /** With it each chosen unit offers Replace: another unit in its place. */
  onReplace?: (unitId: string, selection: ISkirmishUnitSelection) => void;
  /**
   * The sandbox's look: no pilots to choose, a catalog that folds on a phone
   * and Battle Miniature behind a button.
   */
  sandbox?: boolean;
  /** Battle Values by unit reference, for units that bring none. */
  battleValues?: Readonly<Record<string, number>>;
  /** The side may hold several of one design. */
  copies?: boolean;
  /** Unit references the catalog lists first. */
  recent?: readonly string[];
}

export function UnitPicker({
  side,
  title,
  maxUnits,
  selectedUnits,
  onAdd,
  onRemove,
  onReplace,
  sandbox = false,
  battleValues,
  copies,
  recent,
}: UnitPickerProps): React.ReactElement {
  const { badge, border, frame, text } = pickerLook(side);

  const [family, setFamily] = useState<UnitFamily>('battlemechs');
  const loaded = useCanonicalUnitCatalog(family);
  const { isLoading, loadError } = loaded;
  const catalog = useMemo(
    () =>
      battleValues
        ? loaded.catalog.map((entry) => {
            const reference = formatUnitReference(entry.id, entry.family);
            const bv = entry.bv || battleValues[reference];
            return bv ? { ...entry, bv } : entry;
          })
        : loaded.catalog,
    [loaded.catalog, battleValues],
  );
  const units = battleValues
    ? selectedUnits.map((unit) =>
        unit.bv ? unit : { ...unit, bv: battleValues[unit.unitId] ?? 0 },
      )
    : selectedUnits;
  // No total while a unit's value is unknown: it would be too low.
  const total = sandbox ? sideBattleValue(units) : undefined;
  const [searchQuery, setSearchQuery] = useState('');
  const [modelsOnly, setModelsOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [tonnageFilter, setTonnageFilter] = useState<TonnageFilter>('all');
  const filteredCatalog = useMemo(
    () =>
      filterCatalog({
        catalog,
        selectedUnits,
        searchQuery,
        tonnageFilter,
        modelsOnly: family === 'battlemechs' && modelsOnly,
        page,
        copies,
        recent,
      }),
    [
      catalog,
      searchQuery,
      selectedUnits,
      tonnageFilter,
      family,
      modelsOnly,
      page,
      copies,
      recent,
    ],
  );
  const isFull = selectedUnits.length >= maxUnits;
  const remainingSlots = maxUnits - selectedUnits.length;
  // Opened for one choice: the next unit folds the catalog again.
  const [openedAt, setOpenedAt] = useState<number>();
  // The unit whose place the next Add takes.
  const [replacingId, setReplacingId] = useState<string>();
  const replacing = selectedUnits.find((unit) => unit.unitId === replacingId);
  const catalogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (replacingId) catalogRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [replacingId]);
  const choose = (selection: ISkirmishUnitSelection) => {
    if (!replacing) return onAdd(selection);
    setReplacingId(undefined);
    onReplace?.(replacing.unitId, selection);
  };
  const folded =
    !replacing &&
    sandbox &&
    !isFull &&
    selectedUnits.length > 0 &&
    openedAt !== selectedUnits.length;

  return (
    <Card
      className={`mb-6 border ${sandbox ? frame : border} ${text}`}
      data-testid={`${side}-unit-picker`}
    >
      <div className="border-edge-box border-b p-4">
        <div className="flex items-center justify-between">
          <h3 className={`font-semibold ${text}`}>{title}</h3>
          <div className="flex items-center gap-2">
            {total !== undefined && (
              <span
                className="text-text-theme-secondary text-xs whitespace-nowrap"
                data-testid={`${side}-battle-value`}
              >
                Battle Value {total.toLocaleString()}
              </span>
            )}
            <Badge variant={badge}>
              {selectedUnits.length} / {maxUnits}
            </Badge>
          </div>
        </div>
      </div>

      <div className="p-4">
        <SelectedUnitsList
          side={side}
          selectedUnits={units}
          onRemove={(unitId) => {
            if (unitId === replacingId) setReplacingId(undefined);
            onRemove(unitId);
          }}
          onReplace={
            onReplace &&
            ((unitId) => {
              // Every unit may take the place, not only the last search's.
              setSearchQuery('');
              setPage(0);
              setReplacingId(unitId);
            })
          }
          sandbox={sandbox}
          copies={copies}
        />
        {folded && (
          <Button
            type="button"
            variant="secondary"
            className="mb-2 w-full md:hidden"
            onClick={() => setOpenedAt(selectedUnits.length)}
          >
            Add Another Unit
          </Button>
        )}
        <div
          ref={catalogRef}
          className={folded ? 'max-md:hidden' : 'scroll-mb-24'}
          data-testid={`${side}-catalog`}
        >
          {replacing && (
            <div
              role="status"
              className="border-accent rounded-control mb-3 flex items-center justify-between gap-2 border px-3 py-1"
              data-testid={`${side}-replacing`}
            >
              <p className="text-text-theme-primary min-w-0 text-sm">
                Replacing {replacing.designation}
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReplacingId(undefined)}
              >
                Cancel
              </Button>
            </div>
          )}
          <CatalogPicker
            sandbox={sandbox}
            modelsOnly={modelsOnly}
            setModelsOnly={(value) => {
              setPage(0);
              setModelsOnly(value);
            }}
            setPage={setPage}
            family={family}
            setFamily={(value) => {
              setPage(0);
              setFamily(value);
            }}
            side={side}
            title={title}
            searchQuery={searchQuery}
            tonnageFilter={tonnageFilter}
            isLoading={isLoading}
            loadError={loadError}
            filteredCatalog={filteredCatalog}
            remainingSlots={replacing ? undefined : remainingSlots}
            isFull={isFull && !replacing}
            maxUnits={maxUnits}
            replacing={!!replacing}
            setSearchQuery={(value) => {
              setPage(0);
              setSearchQuery(value);
            }}
            setTonnageFilter={(value) => {
              setPage(0);
              setTonnageFilter(value);
            }}
            onAdd={choose}
          />
          {(!isFull || replacing) && (
            <SkirmishSavedDesigns
              selectedUnits={copies ? [] : selectedUnits}
              onAdd={choose}
            />
          )}
        </div>
      </div>
    </Card>
  );
}
