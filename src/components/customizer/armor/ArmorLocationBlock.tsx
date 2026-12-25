/**
 * ArmorLocationBlock — an armor location's label and its number
 *
 * All per-type diagrams use this block so every location looks identical.
 */

import React from 'react';

// =============================================================================
// Types
// =============================================================================

export interface ArmorLocationBlockProps {
  /** Short or full label for the armor location (e.g. "Front", "Nose") */
  label: string;
  /** Current armor value */
  current: number;
  /** Maximum armor value; null means there is no individual maximum. */
  max: number | null;
  /** Extra CSS classes on the outer wrapper */
  className?: string;
  /** Accent colour class applied to the current/max counter text (default: cyan) */
  accentClass?: string;
}

// =============================================================================
// Component
// =============================================================================

/** One row: the location's label and "current/max", or "N/A" without either. */
export function ArmorLocationBlock({
  label,
  current,
  max,
  className = '',
  accentClass = 'text-cyan-400',
}: ArmorLocationBlockProps): React.ReactElement {
  const safeMax = max === null ? null : Math.max(0, max);

  return (
    <div
      className={`flex items-baseline justify-between gap-2 ${className}`}
      aria-label={
        safeMax === null
          ? `${label} armor: ${current}`
          : `${label} armor: ${current} of ${safeMax}`
      }
    >
      <span className="text-text-theme-secondary text-xs font-medium tracking-wide">
        {label}
      </span>
      {safeMax === 0 && current === 0 ? (
        <span className="text-text-theme-secondary text-xs italic">N/A</span>
      ) : (
        <span className={`font-mono text-xs tabular-nums ${accentClass}`}>
          {current}
          {safeMax !== null && (
            <span className="text-text-theme-secondary">/{safeMax}</span>
          )}
        </span>
      )}
    </div>
  );
}
