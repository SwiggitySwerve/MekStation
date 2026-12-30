import React, { useId } from 'react';

import { getLocationCenter } from '@/components/customizer/armor/shared/MechSilhouette';
import { compactMechSilhouette } from '@/components/customizer/armor/shared/MechSilhouette.compact';
import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';

import type { IRecordSheetLocationRow } from './recordSheetLiveFacts';

import { getStatusColor, pointsLost } from './recordSheet.helpers';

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
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform={`scale(${unit}) rotate(45)`}
        >
          <path
            d="M2 0v4"
            stroke="var(--tactical-surface)"
            strokeOpacity="0.32"
            strokeWidth="1.2"
          />
        </pattern>
      </defs>
      {Object.entries(locations).map(([name, position]) => {
        const location =
          CATALOG_TO_RUNNER_LOC[name.toUpperCase().replaceAll(' ', '_')];
        const row = rows.find((entry) => entry.location === location);
        const { path } = position;
        if (!row || !path) return null;
        if (row.destroyed) {
          return (
            <g key={location} data-armor-part={location}>
              <path
                d={path}
                fill="none"
                stroke="var(--tactical-danger)"
                strokeWidth={2 * unit}
              />
            </g>
          );
        }
        const { x, y } = getLocationCenter(position);
        const rear =
          row.rearArmor !== undefined &&
          row.maxRearArmor !== undefined &&
          pointsLost(row.rearArmor, row.maxRearArmor)
            ? getStatusColor(row.rearArmor, row.maxRearArmor)
            : undefined;
        return (
          <g key={location} data-armor-part={location}>
            <path
              d={path}
              className={getStatusColor(row.armor, row.maxArmor)}
              fill="currentColor"
              stroke="var(--tactical-surface)"
              strokeWidth={1.2 * unit}
            />
            {location === 'head' && !pointsLost(row.armor, row.maxArmor) && (
              <path
                d="M-5 0h10v2H-5z"
                transform={`translate(${x} ${y}) scale(${unit})`}
                fill="var(--tactical-surface)"
              />
            )}
            {pointsLost(row.structure, row.maxStructure) && (
              <path d={path} fill={`url(#${hatch})`} />
            )}
            {rear ? (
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
