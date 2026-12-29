import React, { useId } from 'react';

import { getLocationCenter } from '@/components/customizer/armor/shared/MechSilhouette';
import { compactMechSilhouette } from '@/components/customizer/armor/shared/MechSilhouette.compact';
import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';

import type { IRecordSheetLocationRow } from './recordSheetLiveFacts';

import { getStatusColor, pointsLost } from './recordSheet.helpers';
import { SHEET_TONE } from './RecordSheetPanels.styles';

function damageTone(current?: number, max?: number) {
  if (
    current === undefined ||
    max === undefined ||
    max <= 0 ||
    !pointsLost(current, max)
  )
    return undefined;
  // Even a light hit must stand out from an intact plate.
  const tone = getStatusColor(current, max);
  return tone === SHEET_TONE.text ? SHEET_TONE.amber : tone;
}

/** The adjacent matrix supplies the accessible readings for this figure. */
export function ArmorSilhouette({
  rows,
  isQuad,
  isTripod,
}: {
  readonly rows: readonly IRecordSheetLocationRow[];
  readonly isQuad?: boolean;
  readonly isTripod?: boolean;
}): React.ReactElement {
  const hatch = useId();
  const { locations, unit, viewBox } = compactMechSilhouette(isQuad, isTripod);
  return (
    <svg
      data-armor-silhouette=""
      width="100%"
      height="100%"
      viewBox={viewBox}
      aria-hidden="true"
      pointerEvents="none"
      strokeLinejoin="round"
    >
      <defs>
        <pattern
          id={hatch}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform={`scale(${unit}) rotate(45)`}
        >
          <path d="M2 0v5" stroke="var(--tactical-surface)" strokeWidth="2" />
        </pattern>
      </defs>
      {Object.entries(locations).map(([name, position]) => {
        const location =
          CATALOG_TO_RUNNER_LOC[name.toUpperCase().replaceAll(' ', '_')];
        const row = rows.find((entry) => entry.location === location);
        const { path } = position;
        if (!row || !path) return null;
        const { x, y } = getLocationCenter(position);
        const rear = damageTone(row.rearArmor, row.maxRearArmor);
        const front = damageTone(row.armor, row.maxArmor);
        return (
          <g key={location} data-armor-part={location}>
            <path
              d={path}
              className={
                row.destroyed ? SHEET_TONE.coral : (front ?? SHEET_TONE.text)
              }
              fill="currentColor"
              fillOpacity={row.destroyed ? 0.2 : 1}
              stroke="var(--tactical-surface)"
              strokeWidth={1.2 * unit}
            />
            {location === 'head' && !row.destroyed && !front && (
              <path
                d="M-5 0h10v2H-5z"
                transform={`translate(${x} ${y}) scale(${unit})`}
                fill="var(--tactical-surface)"
              />
            )}
            {pointsLost(row.structure, row.maxStructure) && (
              <path d={path} fill={`url(#${hatch})`} />
            )}
            {front && !row.destroyed && (
              <circle
                cx={x}
                cy={y}
                r={1.8 * unit}
                fill="var(--tactical-surface)"
                stroke="var(--tactical-text)"
                strokeWidth={0.6 * unit}
              />
            )}
            {row.destroyed ? (
              <g
                fill="none"
                stroke="var(--tactical-danger)"
                strokeWidth={2 * unit}
              >
                <path d={path} strokeDasharray={`${2 * unit} ${2 * unit}`} />
                <path
                  d="M-4-4 4 4M4-4-4 4"
                  transform={`translate(${x} ${y}) scale(${unit})`}
                  stroke="var(--tactical-text-strong)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </g>
            ) : rear ? (
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                className={rear}
                strokeWidth={(row.rearArmor === 0 ? 3 : 2) * unit}
              />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
