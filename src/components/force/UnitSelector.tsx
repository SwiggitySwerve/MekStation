/**
 * Unit Selector Component
 *
 * Modal dialog for selecting a unit/mech to assign to a force slot.
 * Displays available units with filtering and search.
 */

import React, { useState, useMemo } from 'react';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  Card,
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  SearchField,
  Select,
} from '@/components/ui';
import {
  buildNormalizedUnitReferenceSet,
  isUnitReferenceAssigned,
  normalizeUnitReferenceSafe,
  toKnownNonNegativeStat,
} from '@/types/unit/UnitReference';
import { compareBattleValues } from '@/utils/battleValueList';
import { infantryKind } from '@/utils/gameplay/infantry/identity';

// =============================================================================
// Types
// =============================================================================

export interface UnitInfo {
  id: string;
  family?: UnitFamily;
  unitType?: string;
  name: string;
  chassis: string;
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
// Helper Functions
// =============================================================================

function getWeightClassVariant(
  weightClass: string,
): 'emerald' | 'amber' | 'orange' | 'red' | 'muted' {
  switch (weightClass.toLowerCase()) {
    case 'light':
      return 'emerald';
    case 'medium':
      return 'amber';
    case 'heavy':
      return 'orange';
    case 'assault':
      return 'red';
    default:
      return 'muted';
  }
}

function getTechBaseVariant(
  techBase: string,
): 'cyan' | 'emerald' | 'violet' | 'muted' {
  switch (techBase.toLowerCase()) {
    case 'clan':
      return 'cyan';
    case 'is':
      return 'emerald';
    case 'mixed':
      return 'violet';
    default:
      return 'muted';
  }
}

// =============================================================================
// Component
// =============================================================================

export function UnitSelector({
  isOpen,
  onClose,
  onSelect,
  units,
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
          unit.name.toLowerCase().includes(query) ||
          unit.chassis.toLowerCase().includes(query) ||
          unit.model.toLowerCase().includes(query) ||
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
        // Sort by: unassigned first, then by known BV descending (absent/invalid BV last)
        const aAssigned = isUnitReferenceAssigned(assignedSet, a.id, a.family);
        const bAssigned = isUnitReferenceAssigned(assignedSet, b.id, b.family);

        if (aAssigned !== bAssigned) {
          return aAssigned ? 1 : -1;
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
      {/* Bounded so that only the list scrolls and Cancel stays above the phone bar. */}
      <div className="flex max-h-[calc(90vh-11rem)] flex-col gap-4 max-md:max-h-[calc(90vh-16rem)]">
        {/* Search */}
        <SearchField
          label="Search by name, chassis, or model..."
          value={searchQuery}
          onChange={setSearchQuery}
        />

        {/* Filters */}
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Select
            label="Weight"
            variant="compact"
            value={weightClassFilter}
            onChange={(e) => setWeightClassFilter(e.target.value)}
            options={WEIGHT_CLASS_OPTIONS}
          />
          <Select
            label="Tech"
            variant="compact"
            value={techBaseFilter}
            onChange={(e) => setTechBaseFilter(e.target.value)}
            options={TECH_BASE_OPTIONS}
          />
          <Checkbox
            label="Show assigned"
            checked={showAssigned}
            onChange={setShowAssigned}
            className="col-span-2 sm:col-span-1"
          />
        </div>

        {/* Unit list */}
        <div className="flex-1 space-y-2 overflow-y-auto pr-2">
          {filteredUnits.length === 0 ? (
            <EmptyState title="No units found" />
          ) : (
            filteredUnits.map((unit) => {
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

              return (
                <Card
                  key={unitKey}
                  variant={isAssigned ? 'dark' : 'interactive'}
                  onClick={isAssigned ? undefined : () => handleSelect(unit.id)}
                  className={isAssigned ? 'opacity-50' : ''}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-text-theme-primary font-medium">
                          {unit.name}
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
                          variant={getWeightClassVariant(unit.weightClass)}
                          size="sm"
                        >
                          {unit.weightClass}
                        </Badge>
                        <Badge
                          variant={getTechBaseVariant(unit.techBase)}
                          size="sm"
                        >
                          {unit.techBase}
                        </Badge>
                        {isAssigned && (
                          <Badge variant="muted" size="sm">
                            Assigned
                          </Badge>
                        )}
                      </div>
                      <div className="text-text-theme-secondary mt-1 text-sm">
                        {unit.chassis} {unit.model}
                      </div>
                    </div>

                    <div className="ml-4 text-right">
                      <div className="text-accent font-mono text-lg font-bold">
                        {knownBV !== null ? (
                          knownBV.toLocaleString()
                        ) : (
                          <span
                            className="text-text-theme-muted"
                            aria-label="Battle Value unavailable"
                          >
                            —
                          </span>
                        )}
                      </div>
                      <div className="text-text-theme-muted font-mono text-sm">
                        {small ? (
                          // The catalog's battle armor "tonnage" is its
                          // squad size; a platoon has none.
                          small === 'squad' && `${unit.tonnage} Troopers`
                        ) : knownTonnage !== null ? (
                          `${knownTonnage}t`
                        ) : (
                          <span aria-label="Tonnage unavailable">—</span>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        {/* Results count */}
        <div className="text-text-theme-muted text-sm">
          Showing {filteredUnits.length} of {units.length} units
        </div>
      </div>
    </Dialog>
  );
}
