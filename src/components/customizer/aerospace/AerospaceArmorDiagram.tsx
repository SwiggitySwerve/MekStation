/**
 * AerospaceArmorDiagram
 *
 * Fighter and small-craft location diagrams with a separate SI bar.
 * Small craft Side locations have no maximum of their own. Shows the result
 * only: the rows of the armor tab are the one place to edit.
 */

import React from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { maxArcArmorPointsForLocation } from '@/utils/construction/aerospace/armorArcCalculations';

import { ArmorLocationBlock } from '../armor/ArmorLocationBlock';
import { getAerospaceArmorArcs } from './aerospaceLocationLabels';

// =============================================================================
// Helpers
// =============================================================================

/**
 * Delegate to the family-aware bridge. Null means no independent location cap.
 */
function getArcMax(
  tonnage: number,
  subType: AerospaceSubType,
  arc: AerospaceLocation,
): number | null {
  return maxArcArmorPointsForLocation(arc, tonnage, subType);
}

// =============================================================================
// Types
// =============================================================================

interface AerospaceArmorDiagramProps {
  className?: string;
}

// Arc display order with labels matching aerospace-unit-system spec arc names

// =============================================================================
// Component
// =============================================================================

/**
 * Aerospace armor diagram showing 4 arcs + SI bar.
 *
 * The SI bar shows the store's structural integrity: derived for fighters,
 * explicit for small craft.
 */
export function AerospaceArmorDiagram({
  className = '',
}: AerospaceArmorDiagramProps): React.ReactElement {
  const state = useAerospaceStore((s) => s);
  const {
    tonnage,
    aerospaceSubType: subType,
    motionType,
    armorAllocation,
    structuralIntegrity: si,
  } = state;
  const siMax = si; // structural integrity equals SI rating

  return (
    <div
      className={`bg-surface-base border-border-theme-subtle flex flex-col gap-4 rounded-lg border p-4 ${className}`}
      data-testid="aerospace-armor-diagram"
    >
      {/* SI bar — rendered separately above the arc diagram per spec */}
      <div
        className="flex flex-col gap-1"
        aria-label={`Structural Integrity: ${si} of ${siMax}`}
        data-testid="aerospace-si-bar"
      >
        <div className="flex items-baseline justify-between">
          <span className="text-text-theme-secondary text-xs font-medium tracking-wide uppercase">
            Structural Integrity
          </span>
          <span className="font-mono text-xs text-amber-400 tabular-nums">
            {si}
            <span className="text-text-theme-secondary">/{siMax}</span>
          </span>
        </div>
        {/* Horizontal progress bar */}
        <div className="h-2 w-full overflow-hidden rounded bg-slate-700">
          <div
            className="h-full rounded bg-amber-500 transition-all"
            style={{
              width: siMax > 0 ? `${(si / siMax) * 100}%` : '0%',
            }}
          />
        </div>
      </div>

      {/* Fighter silhouette */}
      <div className="flex justify-center">
        <svg
          viewBox="0 0 160 180"
          className="w-full max-w-[140px]"
          aria-hidden="true"
        >
          {subType === AerospaceSubType.SMALL_CRAFT ? (
            <g data-craft-shape={motionType}>
              {motionType === AerospaceMotionType.SPHEROID ? (
                <ellipse
                  cx="80"
                  cy="90"
                  rx="55"
                  ry="70"
                  className="fill-surface-raised stroke-border-theme"
                  strokeWidth="1.5"
                />
              ) : (
                <path
                  d="M80 15 L125 120 L110 155 L50 155 L35 120 Z"
                  className="fill-surface-raised stroke-border-theme"
                  strokeWidth="1.5"
                />
              )}
            </g>
          ) : (
            <g>
              {/* Fuselage */}
              <path
                d="M 80 15 L 95 55 L 95 145 L 80 160 L 65 145 L 65 55 Z"
                className="fill-surface-raised stroke-border-theme"
                strokeWidth="1.5"
              />
              {/* Left wing */}
              <path
                d="M 65 75 L 15 115 L 22 122 L 65 95"
                className="fill-surface-raised stroke-border-theme"
                strokeWidth="1.5"
              />
              {/* Right wing */}
              <path
                d="M 95 75 L 145 115 L 138 122 L 95 95"
                className="fill-surface-raised stroke-border-theme"
                strokeWidth="1.5"
              />
              {/* Nose highlight */}
              <circle
                cx="80"
                cy="30"
                r="6"
                className="fill-cyan-900/30 stroke-cyan-500"
                strokeWidth="1.5"
              />
              {/* Engine exhaust */}
              <ellipse
                cx="75"
                cy="152"
                rx="5"
                ry="3"
                className="fill-amber-900/30 stroke-amber-500"
                strokeWidth="1"
              />
              <ellipse
                cx="85"
                cy="152"
                rx="5"
                ry="3"
                className="fill-amber-900/30 stroke-amber-500"
                strokeWidth="1"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Arc location blocks */}
      <div className="grid grid-cols-2 gap-3">
        {getAerospaceArmorArcs(subType).map(({ arc, label }) => {
          const current = (armorAllocation as Record<string, number>)[arc] ?? 0;
          const max = getArcMax(tonnage, subType, arc);
          return (
            <div key={arc} className="flex flex-col gap-1">
              <ArmorLocationBlock
                label={label}
                current={current}
                max={max}
                accentClass="text-cyan-400"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
