/**
 * Assignment Slot Component
 *
 * Displays a single assignment slot within a force showing:
 * - Slot number and position
 * - Assigned pilot (or empty state)
 * - Assigned unit/mech (or empty state)
 * - Quick actions (clear, swap)
 */

import React from 'react';

import { Card, Badge, Button, IconButton } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { IAssignment, ForcePosition } from '@/types/force';
import { IPilot, IPilotSkills } from '@/types/pilot';
import { toKnownNonNegativeStat } from '@/types/unit/UnitReference';

// =============================================================================
// Types
// =============================================================================

export interface AssignmentSlotProps {
  /** The assignment data */
  assignment: IAssignment;
  /** Resolved pilot data (if assigned) */
  pilot?: IPilot | null;
  /** Unit name (if assigned) */
  unitName?: string | null;
  /** Unit BV (if assigned) */
  unitBV?: number;
  /** Unit tonnage (if assigned) */
  unitTonnage?: number;
  /** Whether this slot is selected */
  isSelected?: boolean;
  /** Called when slot is clicked */
  onClick?: () => void;
  /** Called when pilot should be selected */
  onSelectPilot?: () => void;
  /** Called when unit should be selected */
  onSelectUnit?: () => void;
  /** Called when assignment should be cleared */
  onClear?: () => void;
  /** Called when this slot should become the lead */
  onMakeLead?: () => void;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

/** The role to badge; a plain member has none. */
function getPositionLabel(position: ForcePosition): string | null {
  switch (position) {
    case ForcePosition.Commander:
      return 'Commander';
    case ForcePosition.Executive:
      return 'XO';
    case ForcePosition.Lead:
      return 'Lead';
    case ForcePosition.Scout:
      return 'Scout';
    case ForcePosition.FireSupport:
      return 'Fire Support';
    default:
      return null;
  }
}

function getPositionBadgeVariant(
  position: ForcePosition,
): 'amber' | 'cyan' | 'muted' | 'orange' | 'violet' {
  switch (position) {
    case ForcePosition.Commander:
      return 'amber';
    case ForcePosition.Executive:
      return 'amber';
    case ForcePosition.Lead:
      return 'orange';
    case ForcePosition.Scout:
      return 'cyan';
    case ForcePosition.FireSupport:
      return 'violet';
    default:
      return 'muted';
  }
}

function formatSkills(skills: IPilotSkills): string {
  return `${skills.gunnery}/${skills.piloting}`;
}

// =============================================================================
// Component
// =============================================================================

export function AssignmentSlot({
  assignment,
  pilot,
  unitName,
  unitBV,
  unitTonnage,
  isSelected = false,
  onClick,
  onSelectPilot,
  onSelectUnit,
  onClear,
  onMakeLead,
  className = '',
}: AssignmentSlotProps): React.ReactElement {
  const hasPilot = !!pilot;
  const hasUnit = !!unitName;
  const isEmpty = !hasPilot && !hasUnit;
  const isComplete = hasPilot && hasUnit;
  const knownTonnage = toKnownNonNegativeStat(unitTonnage);
  const knownBV = toKnownNonNegativeStat(unitBV);

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClear?.();
  };

  const handleMakeLead = (e: React.MouseEvent) => {
    e.stopPropagation();
    onMakeLead?.();
  };

  const handleSelectPilot = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectPilot?.();
  };

  const handleSelectUnit = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectUnit?.();
  };

  const positionLabel = getPositionLabel(assignment.position);
  // Each part has one height, so an empty slot is as tall as a full one.
  const rowClasses = 'flex min-h-11 items-center md:pointer-fine:min-h-8';

  return (
    <Card
      variant={isSelected ? 'interactive' : 'default'}
      onClick={onClick}
      className={`group ${isSelected ? 'ring-accent ring-2' : ''} ${className}`}
    >
      <div>
        {/* Header: Slot number and position */}
        <div className="mb-2 flex min-h-8 items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-text-theme-secondary font-mono text-sm">
              #{assignment.slot}
            </span>
            {positionLabel && (
              <Badge
                variant={getPositionBadgeVariant(assignment.position)}
                size="sm"
              >
                {positionLabel}
              </Badge>
            )}
          </div>

          {/* Clear button */}
          {!isEmpty && onClear && (
            <IconButton
              icon="close"
              iconSize="inline"
              label="Clear assignment"
              onClick={handleClear}
              className="-my-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
            />
          )}
        </div>

        <div className="text-text-theme-secondary text-xs">Pilot</div>
        <div className={`${rowClasses} mb-2`}>
          {hasPilot ? (
            <div>
              <span className="text-text-theme-primary font-medium">
                {pilot.callsign || pilot.name}
              </span>
              <span className="text-text-theme-secondary ml-2 font-mono text-sm">
                ({formatSkills(pilot.skills)})
              </span>
            </div>
          ) : (
            <Button
              fullWidth
              onClick={handleSelectPilot}
              leftIcon={<AppIcon name="add" size="inline" />}
            >
              Select Pilot
            </Button>
          )}
        </div>

        <div className="text-text-theme-secondary text-xs">Unit</div>
        <div className={`${rowClasses} mb-2`}>
          {hasUnit ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-text-theme-primary font-medium">
                {unitName}
              </span>
              {(knownTonnage !== null || knownBV !== null) && (
                <div className="text-text-theme-secondary flex items-center gap-2 text-sm">
                  {knownTonnage !== null && (
                    <span className="font-mono">{knownTonnage}t</span>
                  )}
                  {knownBV !== null && (
                    <span className="text-accent font-mono">
                      {knownBV.toLocaleString('en-US')} BV
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <Button
              fullWidth
              onClick={handleSelectUnit}
              leftIcon={<AppIcon name="add" size="inline" />}
            >
              Select Unit
            </Button>
          )}
        </div>

        {/* Only what is not ready is said. */}
        <div className={`${rowClasses} justify-between gap-2`}>
          <span className="flex items-center gap-1 text-xs text-amber-400">
            {!isEmpty && !isComplete && (
              <>
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {hasPilot ? 'Needs unit' : 'Needs pilot'}
              </>
            )}
          </span>
          {!isEmpty &&
            assignment.position !== ForcePosition.Lead &&
            onMakeLead && <Button onClick={handleMakeLead}>Make Lead</Button>}
        </div>

        {/* Notes */}
        {assignment.notes && (
          <div className="text-text-theme-secondary mt-2 text-xs italic">
            {assignment.notes}
          </div>
        )}
      </div>
    </Card>
  );
}
