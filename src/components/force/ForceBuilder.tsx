/**
 * Force Builder Component
 *
 * Main component for building and managing a force.
 * Displays all assignment slots with pilot/unit selection,
 * force statistics, and validation warnings.
 */

import React, { useState, useCallback, useMemo } from 'react';

import { Card, Badge, Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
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
  /** Called when assignments should be swapped */
  onSwapAssignments?: (assignmentId1: string, assignmentId2: string) => void;
  /** Called when force name should be edited */
  onEditName?: () => void;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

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
  onSwapAssignments,
  onEditName,
  className = '',
}: ForceBuilderProps): React.ReactElement {
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [swapMode, setSwapMode] = useState(false);
  const [firstSwapSlot, setFirstSwapSlot] = useState<string | null>(null);

  // Handle slot click for selection/swap
  const handleSlotClick = useCallback(
    (assignmentId: string) => {
      if (swapMode) {
        if (!firstSwapSlot) {
          setFirstSwapSlot(assignmentId);
        } else if (firstSwapSlot !== assignmentId) {
          onSwapAssignments?.(firstSwapSlot, assignmentId);
          setSwapMode(false);
          setFirstSwapSlot(null);
        }
      } else {
        setSelectedSlotId(
          selectedSlotId === assignmentId ? null : assignmentId,
        );
      }
    },
    [swapMode, firstSwapSlot, selectedSlotId, onSwapAssignments],
  );

  // Cancel swap mode
  const handleCancelSwap = useCallback(() => {
    setSwapMode(false);
    setFirstSwapSlot(null);
  }, []);

  // Start swap mode
  const handleStartSwap = useCallback(() => {
    setSwapMode(true);
    setFirstSwapSlot(null);
    setSelectedSlotId(null);
  }, []);

  // Calculate force readiness stats
  const stats = useMemo(() => {
    const total = force.assignments.length;
    const withPilot = force.assignments.filter((a) => a.pilotId).length;
    const withUnit = force.assignments.filter((a) => a.unitId).length;
    const complete = force.assignments.filter(
      (a) => a.pilotId && a.unitId,
    ).length;
    const empty = force.assignments.filter(
      (a) => !a.pilotId && !a.unitId,
    ).length;

    return { total, withPilot, withUnit, complete, empty };
  }, [force.assignments]);

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Header */}
      <Card variant="header">
        <div className="flex items-start justify-between">
          <div>
            <div className="mb-2 flex items-center gap-3">
              <h2 className="text-text-theme-primary text-2xl font-bold">
                {force.name}
              </h2>
              {onEditName && (
                <button
                  onClick={onEditName}
                  className="hover:bg-surface-raised text-text-theme-muted hover:text-text-theme-secondary rounded p-1"
                  title="Edit name"
                >
                  <AppIcon name="edit" size="inline" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Badge variant="slate" size="md">
                {getForceTypeName(force.forceType)}
              </Badge>
              <Badge variant={getStatusBadgeVariant(force.status)} size="md">
                {getStatusLabel(force.status)}
              </Badge>
              {force.affiliation && (
                <span className="text-text-theme-secondary text-sm">
                  {force.affiliation}
                </span>
              )}
            </div>
          </div>

          {/* Stats */}
          <div className="text-right">
            <ForceStatsCompleteness stats={force.stats} />
            <div className="flex items-center gap-4 text-sm">
              <div>
                <span className="text-text-theme-muted">BV Total: </span>
                <span className="text-accent font-mono font-bold">
                  {force.stats.totalBV.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-text-theme-muted">Tonnage: </span>
                <span className="text-text-theme-primary font-mono font-bold">
                  {force.stats.totalTonnage}t
                </span>
              </div>
            </div>
            <div className="text-text-theme-secondary mt-1 text-sm">
              {stats.complete}/{stats.total} slots ready
            </div>
          </div>
        </div>

        {/* Description */}
        {force.description && (
          <p className="text-text-theme-secondary mt-4">{force.description}</p>
        )}
      </Card>

      {/* Validation Warnings */}
      {validation && validation.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-600/30 bg-amber-900/20 p-4">
          <div className="mb-2 flex items-center gap-2">
            <AppIcon name="warning" className="text-amber-400" />
            <span className="font-medium text-amber-400">Warnings</span>
          </div>
          <ul className="space-y-1">
            {validation.warnings.map((warning, index) => (
              <li
                key={`${warning.code}-${index}`}
                className="text-sm text-amber-200"
              >
                {warning.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Validation Errors */}
      {validation && validation.errors.length > 0 && (
        <div className="rounded-lg border border-red-600/30 bg-red-900/20 p-4">
          <div className="mb-2 flex items-center gap-2">
            <AppIcon name="info" className="text-red-400" />
            <span className="font-medium text-red-400">Errors</span>
          </div>
          <ul className="space-y-1">
            {validation.errors.map((error, index) => (
              <li
                key={`${error.code}-${index}`}
                className="text-sm text-red-200"
              >
                {error.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-3">
        {swapMode ? (
          <>
            <span className="text-text-theme-secondary text-sm">
              {firstSwapSlot
                ? 'Select second slot to swap with'
                : 'Select first slot to swap'}
            </span>
            <Button variant="ghost" size="sm" onClick={handleCancelSwap}>
              Cancel
            </Button>
          </>
        ) : (
          <Button variant="ghost" size="sm" onClick={handleStartSwap}>
            <AppIcon name="swap" size="inline" className="mr-1" />
            Swap Slots
          </Button>
        )}
      </div>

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
              isSelected={
                selectedSlotId === assignment.id ||
                firstSwapSlot === assignment.id
              }
              onClick={() => handleSlotClick(assignment.id)}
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
