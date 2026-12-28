/**
 * Pilot Selector Component
 *
 * Modal dialog for selecting a pilot to assign to a force slot.
 * Displays available pilots with filtering and search.
 */

import React, { useState, useMemo } from 'react';

import { PilotStatusBadge } from '@/components/pilots/PilotStatusBadge';
import { SkillLevelBadge } from '@/components/pilots/SkillLevel';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  SearchField,
} from '@/components/ui';
import { IPilot, PilotStatus } from '@/types/pilot';

// =============================================================================
// Types
// =============================================================================

export interface PilotSelectorProps {
  /** Whether the dialog is open */
  isOpen: boolean;
  /** Called when dialog should close */
  onClose: () => void;
  /** Called when a pilot is selected */
  onSelect: (pilotId: string) => void;
  /** Available pilots to choose from */
  pilots: readonly IPilot[];
  /** Pilot IDs that are already assigned (shown as unavailable) */
  assignedPilotIds?: readonly string[];
  /** Title for the dialog */
  title?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

export function isAvailableForAssignment(pilot: IPilot): boolean {
  return (
    pilot.status === PilotStatus.Active || pilot.status === PilotStatus.Injured
  );
}

function isPilotSelectable(
  pilot: IPilot,
  assignedSet: ReadonlySet<string>,
): boolean {
  return isAvailableForAssignment(pilot) && !assignedSet.has(pilot.id);
}

function pilotMatchesSearch(pilot: IPilot, normalizedQuery: string): boolean {
  return (
    normalizedQuery.length === 0 ||
    pilot.name.toLowerCase().includes(normalizedQuery) ||
    pilot.callsign?.toLowerCase().includes(normalizedQuery) ||
    pilot.affiliation?.toLowerCase().includes(normalizedQuery) ||
    false
  );
}

function comparePilotOptions(
  assignedSet: ReadonlySet<string>,
  a: IPilot,
  b: IPilot,
): number {
  const aAvailable = isPilotSelectable(a, assignedSet);
  const bAvailable = isPilotSelectable(b, assignedSet);

  if (aAvailable !== bAvailable) {
    return aAvailable ? -1 : 1;
  }

  const aSkill = a.skills.gunnery + a.skills.piloting;
  const bSkill = b.skills.gunnery + b.skills.piloting;
  return aSkill === bSkill ? a.name.localeCompare(b.name) : aSkill - bSkill;
}

function useFilteredPilots(
  pilots: readonly IPilot[],
  assignedPilotIds: readonly string[],
  searchQuery: string,
  showUnavailable: boolean,
): readonly IPilot[] {
  return useMemo(() => {
    const assignedSet = new Set(assignedPilotIds);
    const normalizedQuery = searchQuery.toLowerCase();

    return pilots
      .filter((pilot) => {
        const matchesSearch = pilotMatchesSearch(pilot, normalizedQuery);
        const matchesAvailability =
          showUnavailable || isPilotSelectable(pilot, assignedSet);
        return matchesSearch && matchesAvailability;
      })
      .sort((a, b) => comparePilotOptions(assignedSet, a, b));
  }, [pilots, searchQuery, showUnavailable, assignedPilotIds]);
}

interface PilotSelectorFiltersProps {
  readonly searchQuery: string;
  readonly showUnavailable: boolean;
  readonly onSearchQueryChange: (value: string) => void;
  readonly onShowUnavailableChange: (value: boolean) => void;
}

function PilotSelectorFilters({
  searchQuery,
  showUnavailable,
  onSearchQueryChange,
  onShowUnavailableChange,
}: PilotSelectorFiltersProps): React.ReactElement {
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1">
        <SearchField
          label="Search pilots"
          placeholder="Search pilots..."
          value={searchQuery}
          onChange={onSearchQueryChange}
        />
      </div>
      <Checkbox
        label="Show Unavailable"
        checked={showUnavailable}
        onChange={onShowUnavailableChange}
      />
    </div>
  );
}

interface PilotCardProps {
  readonly pilot: IPilot;
  readonly isAssigned: boolean;
  readonly onSelect: (pilotId: string) => void;
}

function PilotCard({
  pilot,
  isAssigned,
  onSelect,
}: PilotCardProps): React.ReactElement {
  const isUnavailable = !isAvailableForAssignment(pilot) || isAssigned;

  return (
    <li>
      <button
        type="button"
        disabled={isUnavailable}
        onClick={() => onSelect(pilot.id)}
        className="border-edge-press bg-surface-base/30 enabled:hover:border-border-theme-strong enabled:hover:bg-surface-base/50 rounded-control flex w-full items-center justify-between gap-3 border p-3 text-left"
      >
        <span>
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-text-theme-primary font-normal">
              {pilot.callsign || pilot.name}
            </span>
            {pilot.callsign && (
              <span className="text-text-theme-secondary">({pilot.name})</span>
            )}
            {pilot.status !== PilotStatus.Active && (
              <PilotStatusBadge status={pilot.status} size="sm" />
            )}
            {isAssigned && (
              <Badge variant="muted" size="sm">
                Assigned
              </Badge>
            )}
          </span>
          {pilot.affiliation && (
            <span className="text-text-theme-secondary mt-1 block text-xs">
              {pilot.affiliation}
            </span>
          )}
        </span>

        <span className="flex flex-col items-end gap-1">
          <span className="text-accent font-mono">
            {pilot.skills.gunnery}/{pilot.skills.piloting}
          </span>
          <SkillLevelBadge value={pilot.skills.gunnery} />
        </span>
      </button>
    </li>
  );
}

interface PilotListProps {
  readonly pilots: readonly IPilot[];
  readonly assignedPilotIds: readonly string[];
  readonly onSelect: (pilotId: string) => void;
}

function PilotList({
  pilots,
  assignedPilotIds,
  onSelect,
}: PilotListProps): React.ReactElement {
  return (
    <div className="flex-1 overflow-y-auto pr-2">
      {pilots.length === 0 ? (
        <EmptyState
          title="No pilots found"
          message="Change the search, or turn on Show Unavailable."
        />
      ) : (
        <ul className="space-y-2">
          {pilots.map((pilot) => (
            <PilotCard
              key={pilot.id}
              pilot={pilot}
              isAssigned={assignedPilotIds.includes(pilot.id)}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// =============================================================================
// Component
// =============================================================================

export function PilotSelector({
  isOpen,
  onClose,
  onSelect,
  pilots,
  assignedPilotIds = [],
  title = 'Select Pilot',
}: PilotSelectorProps): React.ReactElement | null {
  const [searchQuery, setSearchQuery] = useState('');
  const [showUnavailable, setShowUnavailable] = useState(false);
  const filteredPilots = useFilteredPilots(
    pilots,
    assignedPilotIds,
    searchQuery,
    showUnavailable,
  );

  const handleSelect = (pilotId: string) => {
    onSelect(pilotId);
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
      hideCloseButton
      footer={
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      }
    >
      {/* Bounded so that only the list scrolls and Cancel stays above the phone bar. */}
      <div className="flex max-h-[calc(90vh-11rem)] flex-col gap-4 max-md:max-h-[calc(90vh-16rem)]">
        <PilotSelectorFilters
          searchQuery={searchQuery}
          showUnavailable={showUnavailable}
          onSearchQueryChange={setSearchQuery}
          onShowUnavailableChange={setShowUnavailable}
        />

        <PilotList
          pilots={filteredPilots}
          assignedPilotIds={assignedPilotIds}
          onSelect={handleSelect}
        />
      </div>
    </Dialog>
  );
}
