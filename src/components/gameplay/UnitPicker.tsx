/**
 * UnitPicker
 *
 * Per-side unit picker for the pre-battle skirmish setup screen. Lists
 * canonical units from `CanonicalUnitService.getIndex()` and the player's
 * saved designs, supports
 * filter-by-name and tonnage range, and emits add/remove events as the
 * user fills (or empties) two slots per side.
 */

import { useMemo, useState } from 'react';

import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { Badge, Card } from '@/components/ui';

import { filterCatalog, type TonnageFilter } from './UnitPicker.catalog';
import { CatalogPicker, useCanonicalUnitCatalog } from './UnitPicker.parts';
import { SelectedUnitsList } from './UnitPicker.roster';
import { SkirmishSavedDesigns } from './UnitPicker.saved';

// =============================================================================
// Public Props
// =============================================================================

export interface UnitPickerProps {
  /** Visual identifier (Player vs Opponent) — drives accent color. */
  side: 'player' | 'opponent';
  /** Display title (e.g. "Player Force Roster"). */
  title: string;
  /** Maximum unit slots for this side. */
  maxUnits: number;
  /** Currently picked units for this side. */
  selectedUnits: readonly ISkirmishUnitSelection[];
  /** Add a unit to this side. */
  onAdd: (selection: ISkirmishUnitSelection) => void;
  /** Remove a unit from this side by `unitId`. */
  onRemove: (unitId: string) => void;
}

// =============================================================================
// Component
// =============================================================================

export function UnitPicker({
  side,
  title,
  maxUnits,
  selectedUnits,
  onAdd,
  onRemove,
}: UnitPickerProps): React.ReactElement {
  const isOpponent = side === 'opponent';
  const accentClass = isOpponent
    ? 'border-red-500/30 text-red-400'
    : 'border-cyan-500/30 text-cyan-400';
  const [family, setFamily] = useState<UnitFamily>('battlemechs');
  const { catalog, isLoading, loadError } = useCanonicalUnitCatalog(family);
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
      }),
    [
      catalog,
      searchQuery,
      selectedUnits,
      tonnageFilter,
      family,
      modelsOnly,
      page,
    ],
  );
  const isFull = selectedUnits.length >= maxUnits;
  const remainingSlots = maxUnits - selectedUnits.length;

  return (
    <Card
      className={`mb-6 border ${accentClass}`}
      data-testid={`${side}-unit-picker`}
    >
      <div className="border-border-theme-subtle border-b p-4">
        <div className="flex items-center justify-between">
          <h3 className={`font-medium ${accentClass}`}>{title}</h3>
          <Badge variant={isOpponent ? 'red' : 'cyan'}>
            {selectedUnits.length} / {maxUnits}
          </Badge>
        </div>
      </div>

      <div className="p-4">
        <SelectedUnitsList
          side={side}
          selectedUnits={selectedUnits}
          onRemove={onRemove}
        />
        <CatalogPicker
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
          remainingSlots={remainingSlots}
          isFull={isFull}
          maxUnits={maxUnits}
          setSearchQuery={(value) => {
            setPage(0);
            setSearchQuery(value);
          }}
          setTonnageFilter={(value) => {
            setPage(0);
            setTonnageFilter(value);
          }}
          onAdd={onAdd}
        />
        {!isFull && (
          <SkirmishSavedDesigns selectedUnits={selectedUnits} onAdd={onAdd} />
        )}
      </div>
    </Card>
  );
}
