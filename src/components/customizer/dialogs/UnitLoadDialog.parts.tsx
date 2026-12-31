import React, { Fragment, useMemo, type RefObject } from 'react';

import { UNIT_FAMILY_LABELS } from '@/components/compendium/units/units.constants';
import { AppIcon } from '@/components/ui/AppIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Input';
import { LoadingState } from '@/components/ui/LoadingState';
import { SearchField } from '@/components/ui/SearchField';
import { IUnitIndexEntry } from '@/services/core/types';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  formatNativeUnitMass,
  usesSmallSupportKilogramReadout,
} from '@/utils/physical/unitMassFormatting';
import {
  UNIT_TECH_LABELS,
  unitTechLabel,
  type UnitTechLabel,
} from '@/utils/unit/unitTechLabel';

import { customizerStyles as cs } from '../styles';
import { rowsWithWidestTexts, useLibraryRowGroups } from './libraryRowGroups';

export type UnitSource = 'all' | 'canonical' | 'custom';

export interface UnitWithSource extends IUnitIndexEntry {
  source: 'canonical' | 'custom';
  currentVersion?: number;
  year?: number;
}

/** Library rows are identified by (source, family, id); no family means BattleMech. */
export function isSameLibraryUnit(
  a: UnitWithSource,
  b: UnitWithSource | null,
): boolean {
  return (
    !!b &&
    a.id === b.id &&
    a.source === b.source &&
    (a.family ?? 'battlemechs') === (b.family ?? 'battlemechs')
  );
}

function getFamilyLabel(unit: UnitWithSource) {
  return UNIT_FAMILY_LABELS[unit.family ?? 'battlemechs'];
}

/** Units without a mass of their own, such as infantry, show a dash. */
function getMassLabel(unit: UnitWithSource) {
  if (!unit.tonnage) return '—';
  return formatNativeUnitMass(unit.tonnage, {
    kilogramStandard: usesSmallSupportKilogramReadout(unit),
    tonPrecision: Number.isInteger(unit.tonnage) ? 0 : 1,
  });
}

function getTechLabel(unit: UnitWithSource) {
  const label = unitTechLabel(unit);
  return label === TechBase.INNER_SPHERE ? 'IS' : label;
}

export function UnitTableState({
  filteredUnits,
  handleDoubleClick,
  isLoading,
  listRef,
  selectedUnit,
  setSelectedUnit,
}: {
  filteredUnits: UnitWithSource[];
  handleDoubleClick: (unit: UnitWithSource) => void;
  isLoading: boolean;
  /** The element that scrolls the table. */
  listRef: RefObject<HTMLElement | null>;
  selectedUnit: UnitWithSource | null;
  setSelectedUnit: (unit: UnitWithSource) => void;
}): React.ReactElement {
  if (isLoading) {
    return <LoadingState message="Loading units..." />;
  }

  if (filteredUnits.length === 0) {
    return (
      <div className="p-4">
        <EmptyState
          title="No units found"
          message="Try adjusting your search or filters"
        />
      </div>
    );
  }

  return (
    <UnitTable
      filteredUnits={filteredUnits}
      handleDoubleClick={handleDoubleClick}
      listRef={listRef}
      selectedUnit={selectedUnit}
      setSelectedUnit={setSelectedUnit}
    />
  );
}

/** The cell texts whose length differs from unit to unit. */
const COLUMN_TEXTS: readonly ((unit: UnitWithSource) => string)[] = [
  (unit) => unit.chassis,
  (unit) => unit.variant,
  getFamilyLabel,
  getMassLabel,
  (unit) => unit.role ?? '',
  (unit) => unit.era ?? '',
];

function UnitTable({
  filteredUnits,
  handleDoubleClick,
  listRef,
  selectedUnit,
  setSelectedUnit,
}: {
  filteredUnits: UnitWithSource[];
  handleDoubleClick: (unit: UnitWithSource) => void;
  listRef: RefObject<HTMLElement | null>;
  selectedUnit: UnitWithSource | null;
  setSelectedUnit: (unit: UnitWithSource) => void;
}) {
  const { bodyRef, groups, rowHeight } = useLibraryRowGroups(
    filteredUnits,
    listRef,
  );
  const hasStandIns = groups.some((group) => !group.isBuilt);
  const widestUnits = useMemo(
    () => (hasStandIns ? rowsWithWidestTexts(filteredUnits, COLUMN_TEXTS) : []),
    [filteredUnits, hasStandIns],
  );

  const row = (unit: UnitWithSource, position?: number) => (
    <UnitTableRow
      key={`${unit.source}:${unit.family ?? 'battlemechs'}:${unit.id}`}
      onDoubleClick={handleDoubleClick}
      position={position}
      selectedUnit={selectedUnit}
      setSelectedUnit={setSelectedUnit}
      unit={unit}
    />
  );

  return (
    <table
      role="table"
      aria-label="Available units"
      aria-rowcount={filteredUnits.length + 1}
      className={`${cs.dialog.table} unit-columns:table block`}
    >
      <thead
        className={`${cs.dialog.tableHeader} unit-columns:table-header-group z-10 hidden`}
      >
        <tr>
          <th className="px-3 py-2">Chassis</th>
          <th className="px-3 py-2">Model</th>
          <th className="unit-columns:table-cell hidden px-3 py-2">Family</th>
          <th className="px-3 py-2 text-right">Weight</th>
          {/* 32px before Year so it reads apart from the right-aligned
              Weight column beside it. */}
          <th className="unit-columns:table-cell hidden py-2 pr-3 pl-8 text-right">
            Year
          </th>
          <th className="unit-columns:table-cell hidden px-3 py-2">Tech</th>
          <th className="unit-columns:table-cell hidden px-3 py-2">Role</th>
          <th className="unit-columns:table-cell hidden px-3 py-2">Era</th>
          <th className="w-8"></th>
        </tr>
      </thead>
      <tbody
        ref={bodyRef}
        role="rowgroup"
        className={`${cs.dialog.tableBody} unit-columns:table-row-group block`}
      >
        {groups.map((group) =>
          group.isBuilt ? (
            <Fragment key={group.index}>
              {group.rows.map((unit, index) => row(unit, group.start + index))}
            </Fragment>
          ) : (
            <tr
              key={group.index}
              aria-hidden="true"
              data-row-group={group.index}
              className="unit-columns:table-row block"
              style={{ height: rowHeight * group.rows.length }}
            />
          ),
        )}
      </tbody>
      {/* Rows of roughly the widest texts stand here with no height, so columns
          move little while the list builds. Two-line rows have no columns. */}
      {hasStandIns && (
        <tbody
          aria-hidden="true"
          className="unit-columns:table-row-group collapse hidden"
        >
          {widestUnits.map((unit) => row(unit))}
        </tbody>
      )}
    </table>
  );
}

/**
 * Accent bar down the left edge of the selected row (on top of the tinted
 * background and the check mark), so the selection reads at a glance. Two-line
 * rows draw it on the row; the table layout draws it on the first cell.
 */
const SELECTED_ROW_BAR =
  'unit-lines:shadow-[inset_3px_0_0_var(--accent-primary)] unit-columns:[&>td:first-child]:shadow-[inset_3px_0_0_var(--accent-primary)]';

function UnitTableRow({
  onDoubleClick,
  position,
  selectedUnit,
  setSelectedUnit,
  unit,
}: {
  onDoubleClick: (unit: UnitWithSource) => void;
  /** Place in the whole list; the header is row 1. */
  position?: number;
  selectedUnit: UnitWithSource | null;
  setSelectedUnit: (unit: UnitWithSource) => void;
  unit: UnitWithSource;
}) {
  const isSelected = isSameLibraryUnit(unit, selectedUnit);

  return (
    <tr
      role="row"
      aria-rowindex={position === undefined ? undefined : position + 2}
      tabIndex={0}
      aria-selected={isSelected}
      onClick={() => setSelectedUnit(unit)}
      onDoubleClick={() => onDoubleClick(unit)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setSelectedUnit(unit);
        }
      }}
      // A raised-surface hover on unselected rows; the selected row keeps its
      // amber tint, bar and check. Important beats the unlayered row rule.
      className={`${cs.dialog.tableRow} focus-visible:outline-text-theme-primary aria-[selected=false]:hover:!bg-surface-raised unit-columns:table-row unit-columns:p-0 relative block px-4 py-3 pr-10 focus-visible:outline-2 focus-visible:-outline-offset-2 max-sm:snap-start ${
        isSelected ? `${cs.dialog.tableRowSelected} ${SELECTED_ROW_BAR}` : ''
      }`}
    >
      <td
        role="cell"
        className="text-text-theme-primary unit-columns:table-cell unit-columns:px-3 unit-columns:py-1 unit-columns:font-normal inline font-semibold"
      >
        <span>{unit.chassis}</span>
        {unit.clanName && ` (${unit.clanName})`}{' '}
      </td>
      <td
        role="cell"
        className="text-text-theme-primary unit-columns:text-text-theme-secondary unit-columns:table-cell unit-columns:px-3 unit-columns:py-1 unit-columns:font-normal inline font-semibold"
      >
        <UnitVariantLabel unit={unit} />
      </td>
      <td className="text-text-theme-secondary unit-columns:table-cell hidden px-3 py-1">
        {getFamilyLabel(unit)}
      </td>
      <td
        role="cell"
        className="text-text-theme-secondary unit-columns:table-cell unit-columns:px-3 unit-columns:py-1 unit-columns:text-right unit-columns:text-sm mt-1 block text-xs tabular-nums"
      >
        <span className={unit.tonnage ? undefined : 'unit-lines:hidden'}>
          {getMassLabel(unit)}
          <span className="unit-columns:hidden"> · </span>
        </span>
        <span className="unit-columns:hidden">
          {getFamilyLabel(unit)}
          {unit.year ? ` · ${unit.year}` : ''} · {getTechLabel(unit)}
          {unit.role ? ` · ${unit.role}` : ''} · <UnitSourceLabel unit={unit} />
        </span>
      </td>
      <td className="text-text-theme-secondary unit-columns:table-cell hidden py-1 pr-3 pl-8 text-right tabular-nums">
        {unit.year ?? '-'}
      </td>
      <td className="text-text-theme-secondary unit-columns:table-cell hidden px-3 py-1">
        {getTechLabel(unit)}
      </td>
      <td className="text-text-theme-secondary unit-columns:table-cell hidden px-3 py-1">
        {unit.role || '\u2014'}
      </td>
      <td className="unit-columns:table-cell hidden px-3 py-1">
        <UnitSourceLabel unit={unit} />
      </td>
      <td className="unit-columns:static unit-columns:px-2 unit-columns:py-1 absolute top-3 right-3 text-right">
        {isSelected && (
          <AppIcon name="check" size="inline" className="text-accent" />
        )}
      </td>
    </tr>
  );
}

function UnitVariantLabel({ unit }: { unit: UnitWithSource }) {
  return (
    <div className="inline-flex items-center gap-2">
      {unit.variant || (
        <span className="text-text-theme-secondary unit-lines:hidden">—</span>
      )}
      {unit.source === 'custom' &&
        unit.currentVersion &&
        unit.currentVersion > 1 && (
          <span className="rounded-tag bg-blue-500/20 px-1 py-0.5 text-xs leading-none text-blue-400">
            v{unit.currentVersion}
          </span>
        )}
    </div>
  );
}

function UnitSourceLabel({ unit }: { unit: UnitWithSource }) {
  if (unit.source === 'custom') {
    return <span className="text-accent">Custom</span>;
  }

  return <span className="text-text-theme-secondary">{unit.era}</span>;
}

export function UnitSearchFilters({
  searchQuery,
  setSearchQuery,
  setSourceFilter,
  setTechBaseFilter,
  setWeightClassFilter,
  sourceFilter,
  techBaseFilter,
  weightClassFilter,
}: {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  setSourceFilter: (source: UnitSource) => void;
  setTechBaseFilter: (techBase: UnitTechLabel | 'all') => void;
  setWeightClassFilter: (weightClass: WeightClass | 'all') => void;
  sourceFilter: UnitSource;
  techBaseFilter: UnitTechLabel | 'all';
  weightClassFilter: WeightClass | 'all';
}): React.ReactElement {
  return (
    <div className="border-edge-box sm:short-screen:grid sm:short-screen:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))] sm:short-screen:items-center sm:short-screen:gap-2 sm:short-screen:space-y-0 sm:short-screen:px-4 sm:short-screen:py-1 sm:short-screen:*:min-w-0 shrink-0 space-y-3 border-b p-4">
      <SearchField
        variant="compact"
        label="Search by chassis or variant"
        placeholder="Search by chassis or variant..."
        value={searchQuery}
        onChange={setSearchQuery}
      />

      <div className="sm:short-screen:contents grid grid-cols-2 gap-2 *:min-w-0 sm:grid-cols-3 sm:gap-3">
        <Select
          variant="compact"
          aria-label="Unit source"
          value={sourceFilter}
          onChange={(event) =>
            setSourceFilter(event.target.value as UnitSource)
          }
          options={[
            { value: 'all', label: 'All Sources' },
            { value: 'custom', label: 'Custom Only' },
            { value: 'canonical', label: 'Official Only' },
          ]}
        />

        <Select
          variant="compact"
          aria-label="Tech base"
          value={techBaseFilter}
          onChange={(event) =>
            setTechBaseFilter(event.target.value as UnitTechLabel | 'all')
          }
          options={[
            { value: 'all', label: 'All Tech Bases' },
            ...UNIT_TECH_LABELS.map((label) => ({ value: label, label })),
          ]}
        />

        <div className="col-span-2 min-w-0 sm:col-span-1">
          <Select
            variant="compact"
            aria-label="Weight class"
            value={weightClassFilter}
            onChange={(event) =>
              setWeightClassFilter(event.target.value as WeightClass | 'all')
            }
            options={[
              { value: 'all', label: 'All Weight Classes' },
              { value: WeightClass.LIGHT, label: 'Light (20–35 t)' },
              { value: WeightClass.MEDIUM, label: 'Medium (40–55 t)' },
              { value: WeightClass.HEAVY, label: 'Heavy (60–75 t)' },
              { value: WeightClass.ASSAULT, label: 'Assault (80–100 t)' },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
