/**
 * Unit Selector Component
 *
 * Modal dialog for selecting a unit/mech to assign to a force slot.
 * Displays available units with filtering and search.
 */

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  LoadingState,
  Notice,
  SearchField,
  Select,
  TechBaseBadge,
} from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { TechBase } from '@/types/enums/TechBase';
import {
  buildNormalizedUnitReferenceSet,
  isUnitReferenceAssigned,
  normalizeUnitReferenceSafe,
  toKnownNonNegativeStat,
} from '@/types/unit/UnitReference';
import { compareBattleValues } from '@/utils/battleValueList';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { unitNameIncludes } from '@/utils/unit/composeUnitName';

// =============================================================================
// Types
// =============================================================================

export interface UnitInfo {
  id: string;
  family?: UnitFamily;
  unitType?: string;
  name: string;
  chassis: string;
  clanName?: string;
  model: string;
  tonnage: number;
  bv?: number;
  techBase: 'IS' | 'Clan' | 'Mixed';
  weightClass: 'Light' | 'Medium' | 'Heavy' | 'Assault';
}

export interface UnitSelectorProps {
  /** Whether the dialog is open */
  isOpen: boolean;
  /** Called when dialog should close */
  onClose: () => void;
  /** Called when a unit is selected */
  onSelect: (unitId: string) => void;
  /** Available units to choose from */
  units: readonly UnitInfo[];
  /** Whether `units` is still being loaded, or could not be */
  listState?: 'loading' | 'ready' | 'failed';
  /** Loads the units again after they could not be loaded */
  onRetry?: () => void;
  /** Unit IDs that are already assigned (shown as unavailable) */
  assignedUnitIds?: readonly string[];
  /** Title for the dialog */
  title?: string;
}

// =============================================================================
// Filter Choices
// =============================================================================

const WEIGHT_CLASS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' },
  { value: 'assault', label: 'Assault' },
];

const TECH_BASE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'is', label: 'Inner Sphere' },
  { value: 'clan', label: 'Clan' },
  { value: 'mixed', label: 'Mixed' },
];

// =============================================================================
// Display Rules
// =============================================================================

const isBattleMech = ({ family }: UnitInfo): boolean =>
  family === undefined || family === 'battlemechs';

/** How many matching units the list draws; the rest are found by searching. */
const DRAWN_UNITS = 100;

const WEIGHT_CLASS_VARIANTS = {
  Light: 'emerald',
  Medium: 'amber',
  Heavy: 'orange',
  Assault: 'red',
} as const;

// =============================================================================
// Component
// =============================================================================

export function UnitSelector({
  isOpen,
  onClose,
  onSelect,
  units,
  listState = 'ready',
  onRetry,
  assignedUnitIds = [],
  title = 'Select Unit',
}: UnitSelectorProps): React.ReactElement | null {
  const [searchQuery, setSearchQuery] = useState('');
  const [weightClassFilter, setWeightClassFilter] = useState<string>('all');
  const [techBaseFilter, setTechBaseFilter] = useState<string>('all');
  const [showAssigned, setShowAssigned] = useState(false);

  const assignedSet = useMemo(
    () => buildNormalizedUnitReferenceSet(assignedUnitIds),
    [assignedUnitIds],
  );

  // Filter and sort units
  const filteredUnits = useMemo(() => {
    return units
      .filter((unit) => {
        // Search filter
        const query = searchQuery.toLowerCase();
        const matchesSearch =
          !searchQuery ||
          unitNameIncludes({ ...unit, variant: unit.model }, query) ||
          (unit.unitType?.toLowerCase().includes(query) ?? false) ||
          (unit.family?.toLowerCase().includes(query) ?? false);

        // Weight class filter
        const matchesWeightClass =
          weightClassFilter === 'all' ||
          unit.weightClass.toLowerCase() === weightClassFilter.toLowerCase();

        // Tech base filter
        const matchesTechBase =
          techBaseFilter === 'all' ||
          unit.techBase.toLowerCase() === techBaseFilter.toLowerCase();

        // Assigned filter
        const isAssigned = isUnitReferenceAssigned(
          assignedSet,
          unit.id,
          unit.family,
        );
        const matchesAssignedFilter = showAssigned || !isAssigned;

        return (
          matchesSearch &&
          matchesWeightClass &&
          matchesTechBase &&
          matchesAssignedFilter
        );
      })
      .sort((a, b) => {
        // Sort by: unassigned first, BattleMechs before the rest (a WarShip has the
        // highest value of all), then known BV descending (absent/invalid BV last)
        const aAssigned = isUnitReferenceAssigned(assignedSet, a.id, a.family);
        const bAssigned = isUnitReferenceAssigned(assignedSet, b.id, b.family);

        if (aAssigned !== bAssigned) {
          return aAssigned ? 1 : -1;
        }
        if (isBattleMech(a) !== isBattleMech(b)) {
          return isBattleMech(a) ? -1 : 1;
        }

        return (
          compareBattleValues(a.bv, b.bv, 'desc') ||
          a.name.localeCompare(b.name) ||
          a.id.localeCompare(b.id)
        );
      });
  }, [
    units,
    searchQuery,
    weightClassFilter,
    techBaseFilter,
    showAssigned,
    assignedSet,
  ]);

  // A failure disables the control in use and Try Again goes with its message, so
  // both would leave the focus nowhere.
  const searchRef = useRef<HTMLInputElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const failed = isOpen && listState === 'failed';
  const hadFailed = useRef(false);
  useLayoutEffect(() => {
    if (failed) retryRef.current?.focus();
    else if (isOpen && hadFailed.current) searchRef.current?.focus();
    hadFailed.current = failed;
  }, [isOpen, failed]);

  const handleSelect = (unitId: string) => {
    onSelect(unitId);
    onClose();
  };

  if (!isOpen) {
    return null;
  }

  return (
    // No close button in the header: the search box takes the first focus.
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      className="max-w-2xl"
      hideCloseButton
      footer={
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      }
    >
      {/* One height in every state, so nothing moves when the list arrives. Only
          the list scrolls, and Cancel stays above the phone bar. */}
      <div className="flex h-[calc(90vh-11rem)] flex-col gap-4 max-md:h-[calc(90vh-16rem)]">
        <fieldset disabled={failed} className="min-w-0 space-y-4">
          {/* Search */}
          <SearchField
            ref={searchRef}
            label="Search units"
            placeholder="Search by name, chassis, or model..."
            value={searchQuery}
            onChange={setSearchQuery}
          />

          {/* Filters */}
          <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Select
              label="Weight Class"
              variant="compact"
              value={weightClassFilter}
              onChange={(e) => setWeightClassFilter(e.target.value)}
              options={WEIGHT_CLASS_OPTIONS}
            />
            <Select
              label="Tech Base"
              variant="compact"
              value={techBaseFilter}
              onChange={(e) => setTechBaseFilter(e.target.value)}
              options={TECH_BASE_OPTIONS}
            />
            <Checkbox
              label="Show Assigned"
              checked={showAssigned}
              onChange={setShowAssigned}
              className={`col-span-2 flex items-center sm:col-span-1 ${CONTROL_HEIGHT}`}
            />
          </div>
        </fieldset>

        {/* Unit list */}
        <div className="flex-1 overflow-y-auto">
          {listState === 'loading' ? (
            <LoadingState message="Loading units..." />
          ) : listState === 'failed' ? (
            <Notice
              title="The units could not be loaded"
              action={
                <Button
                  ref={retryRef}
                  variant="primary"
                  onClick={onRetry}
                  className="max-sm:w-full"
                >
                  Try Again
                </Button>
              }
            >
              Check your connection and try again.
            </Notice>
          ) : filteredUnits.length === 0 ? (
            <EmptyState
              title="No units found"
              message="Change the search or the filters."
            />
          ) : (
            <ul className="space-y-2 pr-2">
              {filteredUnits.slice(0, DRAWN_UNITS).map((unit) => {
                const isAssigned = isUnitReferenceAssigned(
                  assignedSet,
                  unit.id,
                  unit.family,
                );
                const knownBV = toKnownNonNegativeStat(unit.bv);
                const knownTonnage = toKnownNonNegativeStat(unit.tonnage);
                const small = infantryKind({ unitType: unit.family });
                const unitKey =
                  normalizeUnitReferenceSafe(unit.id, unit.family) ?? unit.id;
                const design = `${unit.chassis} ${unit.model}`;

                return (
                  <li key={unitKey}>
                    <button
                      type="button"
                      disabled={isAssigned}
                      onClick={() => handleSelect(unit.id)}
                      className="border-border-theme-subtle bg-surface-base/30 enabled:hover:border-border-theme enabled:hover:bg-surface-base/50 flex w-full items-center justify-between gap-4 rounded-lg border p-3 text-left"
                    >
                      <span className="flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-text-theme-primary font-medium">
                            {unit.name}
                            {unit.clanName && ` (${unit.clanName})`}
                          </span>
                          {unit.family && unit.family !== 'battlemechs' && (
                            <Badge variant="slate" size="sm">
                              {small === 'platoon'
                                ? 'Platoon'
                                : small === 'squad'
                                  ? 'Battle Armor'
                                  : (unit.unitType ?? unit.family)}
                            </Badge>
                          )}
                          <Badge
                            variant={WEIGHT_CLASS_VARIANTS[unit.weightClass]}
                            size="sm"
                          >
                            {unit.weightClass}
                          </Badge>
                          <TechBaseBadge
                            techBase={
                              unit.techBase === 'Clan'
                                ? TechBase.CLAN
                                : TechBase.INNER_SPHERE
                            }
                            isMixedTech={
                              unit.techBase === 'Mixed' ? true : undefined
                            }
                          />
                          {isAssigned && (
                            <Badge variant="muted" size="sm">
                              Assigned
                            </Badge>
                          )}
                        </span>
                        {design !== unit.name && (
                          <span className="text-text-theme-secondary mt-1 block text-xs">
                            {design}
                          </span>
                        )}
                      </span>

                      <span className="text-right">
                        <span className="text-accent block font-mono font-bold">
                          {knownBV !== null ? (
                            knownBV.toLocaleString()
                          ) : (
                            <span
                              className="text-text-theme-secondary"
                              aria-label="Battle Value unavailable"
                            >
                              —
                            </span>
                          )}
                        </span>
                        <span className="text-text-theme-secondary block font-mono text-xs">
                          {small ? (
                            // The catalog's battle armor "tonnage" is its
                            // squad size; a platoon has none.
                            small === 'squad' && `${unit.tonnage} Troopers`
                          ) : knownTonnage !== null ? (
                            `${knownTonnage.toLocaleString('en-US')}t`
                          ) : (
                            <span aria-label="Tonnage unavailable">—</span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Results count */}
        {listState === 'ready' && (
          <div className="text-text-theme-secondary text-sm">
            {filteredUnits.length > DRAWN_UNITS
              ? `Showing ${DRAWN_UNITS} of ${filteredUnits.length.toLocaleString('en-US')}. Search to narrow the list.`
              : `Showing ${filteredUnits.length} of ${units.length.toLocaleString('en-US')} units`}
          </div>
        )}
      </div>
    </Dialog>
  );
}
