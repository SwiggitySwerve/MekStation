/**
 * Force Builder Component
 *
 * Main component for building and managing a force.
 * The force's type, status and totals, the validation messages and every
 * assignment slot with pilot/unit selection.
 */

import React, { useState } from 'react';

import { Badge, Notice } from '@/components/ui';
import {
  IForce,
  IForceValidation,
  ForceStatus,
  getForceTypeName,
} from '@/types/force';
import { IPilot } from '@/types/pilot';
import { normalizeUnitReferenceSafe } from '@/types/unit/UnitReference';

import { AssignmentSlot } from './AssignmentSlot';
import { ForceStatsCompleteness } from './ForceStatsCompleteness';

// =============================================================================
// Types
// =============================================================================

export interface ForceBuilderProps {
  /** The force being built/edited */
  force: IForce;
  /** Resolved pilot data for each assignment (keyed by pilotId) */
  pilots: Map<string, IPilot>;
  /** Unit data for each assignment (keyed by canonical unit reference) */
  units: Map<string, { name: string; bv?: number; tonnage: number }>;
  /** Validation result */
  validation?: IForceValidation;
  /** Called when a pilot should be selected for an assignment */
  onSelectPilot?: (assignmentId: string) => void;
  /** Called when a unit should be selected for an assignment */
  onSelectUnit?: (assignmentId: string) => void;
  /** Called when an assignment should be cleared */
  onClearAssignment?: (assignmentId: string) => void;
  /** Called when a slot should become the lead */
  onMakeLead?: (assignmentId: string) => void;
  /** True while the next two slots clicked are to change places. */
  isSwapping?: boolean;
  /** Called when assignments should be swapped */
  onSwapAssignments?: (assignmentId1: string, assignmentId2: string) => void;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

/** Warnings the slot count and the slots themselves already say. */
const SAID_BY_SLOTS = new Set([
  'EMPTY_SLOTS',
  'PILOT_NO_MECH',
  'MECH_NO_PILOT',
]);

function getStatusBadgeVariant(
  status: ForceStatus,
): 'emerald' | 'amber' | 'cyan' | 'muted' {
  switch (status) {
    case ForceStatus.Active:
      return 'emerald';
    case ForceStatus.Maintenance:
      return 'amber';
    case ForceStatus.Transit:
      return 'cyan';
    case ForceStatus.Disbanded:
      return 'muted';
    default:
      return 'muted';
  }
}

function resolveAssignedUnit(
  units: ForceBuilderProps['units'],
  unitId: string,
): { name: string; bv?: number; tonnage: number } | undefined {
  const direct = units.get(unitId);
  if (direct) return direct;
  const canonicalRef = normalizeUnitReferenceSafe(unitId);
  return canonicalRef ? units.get(canonicalRef) : undefined;
}

function getStatusLabel(status: ForceStatus): string {
  switch (status) {
    case ForceStatus.Active:
      return 'Active';
    case ForceStatus.Maintenance:
      return 'Maintenance';
    case ForceStatus.Transit:
      return 'Transit';
    case ForceStatus.Disbanded:
      return 'Disbanded';
    default:
      return 'Unknown';
  }
}

// =============================================================================
// Component
// =============================================================================

export function ForceBuilder({
  force,
  pilots,
  units,
  validation,
  onSelectPilot,
  onSelectUnit,
  onClearAssignment,
  onMakeLead,
  isSwapping = false,
  onSwapAssignments,
  className = '',
}: ForceBuilderProps): React.ReactElement {
  const [firstSwapSlot, setFirstSwapSlot] = useState<string | null>(null);
  // Leaving swap mode forgets the first slot.
  if (!isSwapping && firstSwapSlot !== null) setFirstSwapSlot(null);

  const handleSlotClick = (assignmentId: string) => {
    if (!isSwapping) return;
    if (!firstSwapSlot) {
      setFirstSwapSlot(assignmentId);
    } else if (firstSwapSlot !== assignmentId) {
      setFirstSwapSlot(null);
      onSwapAssignments?.(firstSwapSlot, assignmentId);
    }
  };

  const readySlots = force.assignments.filter(
    (a) => a.pilotId && a.unitId,
  ).length;
  const warnings = validation?.warnings.filter(
    (warning) => !SAID_BY_SLOTS.has(warning.code),
  );

  return (
    <div className={`space-y-4 ${className}`}>
      <div className="-mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Badge variant="slate">{getForceTypeName(force.forceType)}</Badge>
        <Badge variant={getStatusBadgeVariant(force.status)}>
          {getStatusLabel(force.status)}
        </Badge>
        {force.affiliation && (
          <span className="text-text-theme-secondary">{force.affiliation}</span>
        )}
        <div>
          <span className="text-text-theme-secondary">BV Total: </span>
          <span className="text-accent font-mono font-bold">
            {force.stats.totalBV.toLocaleString()}
          </span>
        </div>
        <div>
          <span className="text-text-theme-secondary">Tonnage: </span>
          <span className="text-text-theme-primary font-mono font-bold">
            {force.stats.totalTonnage}t
          </span>
        </div>
        <span className="text-text-theme-secondary">
          {readySlots} of {force.assignments.length} slots ready
        </span>
      </div>
      <ForceStatsCompleteness stats={force.stats} />

      {force.description && (
        <p className="text-text-theme-secondary text-sm">{force.description}</p>
      )}

      {warnings && warnings.length > 0 && (
        <Notice tone="warning" title="Warnings">
          <ul className="space-y-1">
            {warnings.map((warning, index) => (
              <li key={`${warning.code}-${index}`}>{warning.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      {validation && validation.errors.length > 0 && (
        <Notice title="Errors">
          <ul className="space-y-1">
            {validation.errors.map((error, index) => (
              <li key={`${error.code}-${index}`}>{error.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      {isSwapping && (
        <p role="status" className="text-accent text-sm">
          {firstSwapSlot
            ? 'Select second slot to swap with'
            : 'Select first slot to swap'}
        </p>
      )}

      {/* Assignment Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {force.assignments.map((assignment) => {
          const pilot = assignment.pilotId
            ? pilots.get(assignment.pilotId)
            : null;
          const unit = assignment.unitId
            ? resolveAssignedUnit(units, assignment.unitId)
            : null;

          return (
            <AssignmentSlot
              key={assignment.id}
              assignment={assignment}
              pilot={pilot}
              unitName={unit?.name}
              unitBV={unit?.bv}
              unitTonnage={unit?.tonnage}
              isSelected={firstSwapSlot === assignment.id}
              onClick={
                isSwapping ? () => handleSlotClick(assignment.id) : undefined
              }
              onSelectPilot={() => onSelectPilot?.(assignment.id)}
              onSelectUnit={() => onSelectUnit?.(assignment.id)}
              onClear={() => onClearAssignment?.(assignment.id)}
              onMakeLead={onMakeLead && (() => onMakeLead(assignment.id))}
            />
          );
        })}
      </div>
    </div>
  );
}
