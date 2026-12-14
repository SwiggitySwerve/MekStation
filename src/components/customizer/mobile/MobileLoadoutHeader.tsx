/**
 * Mobile Loadout Header Component
 *
 * Compact always-visible status bar for mobile devices showing key unit stats.
 * Displays Weight, Slots, Heat, and BV with color-coded status indicators.
 * Tapping expands to full-screen equipment list.
 *
 * @spec c:\Users\wroll\.cursor\plans\mobile_loadout_full-screen_redesign_00a59d27.plan.md
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { formatTons } from '@/utils/formatting';
import { formatTonnage } from '@/utils/physical/tonnage';

import {
  BUILD_STATUS_KIND_TEXT_CLASS,
  SeverityIcon,
} from '../shared/BuildStatusLabel';
import {
  getBattleValueReadout,
  getCapacityStatus,
  getHeatReadout,
  getWeightStatus,
  STAT_STATUS_TEXT_CLASS,
  type StatStatus,
} from '../shared/unitStatStatus';

// =============================================================================
// Types
// =============================================================================

export interface MobileLoadoutStats {
  /** Weight used in tons */
  weightUsed: number;
  /** Maximum weight (tonnage) */
  weightMax: number;
  /** Critical slots used */
  slotsUsed: number;
  /** Total critical slots */
  slotsMax: number;
  /** Heat generated (undefined when equipment data is unavailable) */
  heatGenerated?: number;
  /** Heat dissipation */
  heatDissipation: number;
  /** Battle Value (undefined when equipment data is unavailable) */
  battleValue?: number;
  /** True when BV or heat can't be computed because equipment data is missing */
  equipmentDataUnavailable?: boolean;
  /** Registry load error message, when the equipment data failed to load */
  equipmentDataError?: string;
  /** Total equipment count */
  equipmentCount: number;
  /** Unassigned equipment count */
  unassignedCount: number;
}

interface MobileLoadoutHeaderProps {
  stats: MobileLoadoutStats;
  isExpanded: boolean;
  onToggle: () => void;
  className?: string;
  /** Hide the stats when the page header already shows them. */
  showStats?: boolean;
}

// =============================================================================
// Helper Functions
// =============================================================================

type StatusLevel = StatStatus;

/** Shared readout colors: legal-but-high in the note hue, errors red. */
const statusColors: Record<StatusLevel, string> = STAT_STATUS_TEXT_CLASS;

// =============================================================================
// Stat Display Component
// =============================================================================

interface StatDisplayProps {
  label: string;
  value: string | number;
  max?: string | number;
  status?: StatusLevel;
}

function StatDisplay({
  label,
  value,
  max,
  status = 'normal',
}: StatDisplayProps) {
  return (
    <div className="flex min-w-0 flex-col items-center px-1.5">
      <span className="text-text-theme-secondary truncate text-xs leading-4 tracking-wide uppercase">
        {label}
      </span>
      <div className="flex items-baseline gap-0.5">
        <span className={`text-sm leading-4 font-bold ${statusColors[status]}`}>
          {value}
        </span>
        {max !== undefined && (
          <>
            <span className="text-text-theme-secondary text-xs"> / </span>
            <span className="text-text-theme-secondary text-xs">{max}</span>
          </>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// Main Component
// =============================================================================

export function MobileLoadoutHeader({
  stats,
  isExpanded,
  onToggle,
  className = '',
  showStats = true,
}: MobileLoadoutHeaderProps): React.ReactElement {
  const weightStatus = getWeightStatus(stats.weightUsed, stats.weightMax);
  const slotsStatus = getCapacityStatus(stats.slotsUsed, stats.slotsMax);
  const heat = getHeatReadout(
    stats.heatGenerated,
    stats.heatDissipation,
    stats.equipmentDataError,
  );
  const battleValue = getBattleValueReadout(
    stats.battleValue,
    stats.equipmentDataUnavailable,
    stats.equipmentDataError,
  );

  return (
    <div
      className={`bg-surface-base border-border-theme flex h-[45px] w-full items-center border-t ${className} `}
    >
      {/* Main stats area - tappable to expand loadout */}
      <button
        onClick={onToggle}
        className="active:bg-surface-raised/50 flex h-full flex-1 items-center justify-between px-2 transition-colors"
        aria-expanded={isExpanded}
        aria-label={isExpanded ? 'Collapse loadout' : 'Expand loadout'}
      >
        {showStats ? (
          /* Stats row */
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            <StatDisplay
              label="Weight"
              value={formatTonnage(stats.weightUsed, 1)}
              max={formatTons(stats.weightMax)}
              status={weightStatus}
            />

            <div className="bg-border-theme-subtle h-5 w-px flex-shrink-0" />

            <StatDisplay
              label="Slots"
              value={stats.slotsUsed}
              max={stats.slotsMax}
              status={slotsStatus}
            />

            <div className="bg-border-theme-subtle h-5 w-px flex-shrink-0" />

            <StatDisplay
              label="Heat"
              value={heat.text}
              max={stats.heatDissipation}
              status={heat.status}
            />

            <div className="bg-border-theme-subtle h-5 w-px flex-shrink-0" />

            <StatDisplay
              label="BV"
              value={battleValue.text}
              status={battleValue.status}
            />
          </div>
        ) : (
          <span className="text-text-theme-primary text-sm font-semibold">
            Loadout
          </span>
        )}

        {/* Expand indicator with equipment count */}
        <div className="ml-2 flex flex-shrink-0 items-center gap-1.5">
          {/* Unplaced equipment is an error in the build status too, with
              the same icon, so the state never relies on colour alone. */}
          {stats.unassignedCount > 0 && (
            <span
              data-testid="mobile-loadout-unassigned"
              className={`inline-flex items-center gap-1 text-xs font-medium ${BUILD_STATUS_KIND_TEXT_CLASS.error}`}
            >
              <SeverityIcon kind="error" />
              {stats.unassignedCount} unassigned
            </span>
          )}
          <div className="bg-accent/20 flex items-center gap-1 rounded-full px-2 py-0.5">
            {/* "22 items", as on the wide rail, so the number names what
                it counts. */}
            <span className="text-accent text-xs font-bold whitespace-nowrap tabular-nums">
              {`${stats.equipmentCount} ${stats.equipmentCount === 1 ? 'item' : 'items'}`}
            </span>
            <span
              className={`text-accent text-[10px] transition-transform ${isExpanded ? 'rotate-180' : ''}`}
            >
              <AppIcon name="chevron-up" size="inline" aria-hidden="true" />
            </span>
          </div>
        </div>
      </button>
    </div>
  );
}

export default MobileLoadoutHeader;
