import React from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  ICombatRangeHex,
  IMovementRangeHex,
} from '@/types/gameplay';

import { CoverLevel } from '@/types/gameplay/TerrainTypes';

import {
  coverProjectionOverlayAttributes,
  coverProjectionOverlayLevel,
  coverProjectionOverlayTitleParts,
} from './CoverOverlay.projection';
import {
  formatElevationLabel,
  formatTerrainFeaturesLabel,
} from './HexCell.labels';
import {
  movementCostBandFill,
  movementCostBandFor,
  movementProjectionOverlayAttributes,
  movementProjectionOverlayTitleParts,
} from './MovementCostOverlay.projection';
import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import {
  getPrimaryTerrainFeature,
  getTerrainMovementCost,
  getTerrainCoverLevel,
} from './renderHelpers';

export interface MovementCostOverlayProps {
  hex: IHexCoordinate;
  terrain: IHexTerrain | undefined;
  movementInfo?: IMovementRangeHex;
  projectionExplanation?: string;
}

export const MovementCostOverlay = React.memo(function MovementCostOverlay({
  hex,
  terrain,
  movementInfo,
  projectionExplanation,
}: MovementCostOverlayProps): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const cost = getTerrainMovementCost(terrain);
  const costBand = movementCostBandFor(cost);
  const costBandFill = movementCostBandFill(costBand);
  const terrainTypes = terrain?.features.map((feature) => feature.type) ?? [];
  const terrainLabel = formatTerrainFeaturesLabel(terrainTypes);
  const elevation = terrain?.elevation ?? 0;
  const elevationLabel = formatElevationLabel(elevation);
  const title = [
    `Terrain movement cost ${cost}`,
    `terrain ${terrainLabel}`,
    `elevation ${elevationLabel}`,
    ...movementProjectionOverlayTitleParts({
      movementInfo,
      projectionExplanation,
    }),
  ]
    .filter(Boolean)
    .join('; ');
  const movementProjectionAttributes = movementProjectionOverlayAttributes(
    movementInfo,
    projectionExplanation,
  );

  return (
    <g
      pointerEvents="none"
      data-testid={`movement-cost-overlay-hex-${hex.q}-${hex.r}`}
      data-terrain-movement-cost={cost}
      data-terrain-features={
        terrainTypes.length > 0 ? terrainTypes.join(',') : undefined
      }
      data-terrain-movement-cost-band={costBand}
      data-terrain-movement-cost-fill={costBandFill}
      data-elevation={elevation}
      aria-label={title}
      {...movementProjectionAttributes}
    >
      <title>{title}</title>
      <OverlayUpright
        projection={projection}
        anchor={overlayHexCenter(projection, hex)}
      >
        {({ x, y }) => (
          <>
            <circle
              cx={x}
              cy={y}
              r={12}
              fill={costBandFill}
              stroke="#1e293b"
              strokeWidth={1.5}
              opacity={0.88}
            />
            <text
              x={x}
              y={y + 4}
              textAnchor="middle"
              fontSize={9}
              fontWeight="bold"
              fill="#f8fafc"
            >
              T{cost}
            </text>
          </>
        )}
      </OverlayUpright>
    </g>
  );
});

// =============================================================================
// CoverOverlay
// =============================================================================

export interface CoverOverlayProps {
  hex: IHexCoordinate;
  terrain: IHexTerrain | undefined;
  combatInfo?: ICombatRangeHex;
  projectionExplanation?: string;
}

export const CoverOverlay = React.memo(function CoverOverlay({
  hex,
  terrain,
  combatInfo,
  projectionExplanation,
}: CoverOverlayProps): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  const terrainCoverLevel = getTerrainCoverLevel(terrain);
  const coverLevel =
    coverProjectionOverlayLevel(combatInfo) ?? terrainCoverLevel;
  if (coverLevel === CoverLevel.None) return null;

  const coverLabel = formatCoverOverlayLabel(coverLevel);
  const terrainTypes = terrain?.features.map((feature) => feature.type) ?? [];
  const terrainLabel = formatTerrainFeaturesLabel(terrainTypes);
  const elevation = terrain?.elevation ?? 0;
  const elevationLabel = formatElevationLabel(elevation);
  const primaryTerrain = getPrimaryTerrainFeature(terrain)?.type ?? 'clear';
  const coverTitle = formatCoverOverlayTitle(
    coverLevel,
    terrainLabel,
    elevationLabel,
    coverProjectionOverlayTitleParts({
      combatInfo,
      projectionExplanation,
    }),
  );
  const coverProjectionAttributes = coverProjectionOverlayAttributes({
    combatInfo,
    projectionExplanation,
  });

  let fillColor: string;
  let fillOpacity: number;
  switch (coverLevel) {
    case CoverLevel.Full:
      fillColor = '#22c55e';
      fillOpacity = 0.9;
      break;
    case CoverLevel.Partial:
      fillColor = '#eab308';
      fillOpacity = 0.8;
      break;
  }

  return (
    <g
      pointerEvents="none"
      data-testid={`cover-overlay-hex-${hex.q}-${hex.r}`}
      data-cover-level={coverLevel}
      data-terrain-cover-level={terrainCoverLevel}
      data-cover-source-terrain={primaryTerrain}
      data-terrain-features={
        terrainTypes.length > 0 ? terrainTypes.join(',') : 'clear'
      }
      data-elevation={elevation}
      aria-label={coverTitle}
      {...coverProjectionAttributes}
    >
      <title>{coverTitle}</title>
      <OverlayUpright
        projection={projection}
        anchor={overlayHexCenter(projection, hex)}
      >
        {({ x, y }) => (
          <>
            <path
              d={`M${x},${y - 14} L${x - 10},${y - 6} L${x - 10},${y + 4} Q${x},${y + 14} ${x + 10},${y + 4} L${x + 10},${y - 6} Z`}
              fill={fillColor}
              fillOpacity={fillOpacity}
              stroke="#1e293b"
              strokeWidth={1.5}
            />
            {coverLevel === CoverLevel.Partial && (
              <line
                x1={x - 8}
                y1={y}
                x2={x + 8}
                y2={y}
                stroke="#1e293b"
                strokeWidth={2}
              />
            )}
            <rect
              x={x - 17}
              y={y + 9}
              width={34}
              height={11}
              rx={3}
              fill="#0f172a"
              fillOpacity={0.86}
            />
            <text
              x={x}
              y={y + 17}
              textAnchor="middle"
              fontSize={7}
              fontWeight="bold"
              fill="#f8fafc"
            >
              {coverLabel}
            </text>
          </>
        )}
      </OverlayUpright>
    </g>
  );
});

function formatCoverOverlayLabel(coverLevel: CoverLevel): string {
  switch (coverLevel) {
    case CoverLevel.Full:
      return 'FULL';
    case CoverLevel.Partial:
      return 'PART';
    case CoverLevel.None:
      return 'NONE';
  }
}

function formatCoverOverlayBaseTitle(coverLevel: CoverLevel): string {
  switch (coverLevel) {
    case CoverLevel.Full:
      return 'Full cover';
    case CoverLevel.Partial:
      return 'Partial cover';
    case CoverLevel.None:
      return 'No cover';
  }
}

function formatCoverOverlayTitle(
  coverLevel: CoverLevel,
  terrainLabel: string,
  elevationLabel: string,
  projectionTitleParts: readonly string[] = [],
): string {
  return [
    formatCoverOverlayBaseTitle(coverLevel),
    `terrain ${terrainLabel}`,
    `elevation ${elevationLabel}`,
    ...projectionTitleParts,
  ]
    .filter(Boolean)
    .join('; ');
}

// =============================================================================
// LOSLine
// =============================================================================

export interface LOSLineProps {
  from: IHexCoordinate;
  to: IHexCoordinate;
  hasLOS: boolean;
}

export const LOSLine = React.memo(function LOSLine({
  from,
  to,
  hasLOS,
}: LOSLineProps): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const fromPixel = overlayHexCenter(projection, from);
  const toPixel = overlayHexCenter(projection, to);

  return (
    <line
      x1={fromPixel.x}
      y1={fromPixel.y}
      x2={toPixel.x}
      y2={toPixel.y}
      stroke={hasLOS ? '#22c55e' : '#ef4444'}
      strokeWidth={2}
      strokeOpacity={0.6}
      strokeDasharray={hasLOS ? undefined : '4,4'}
      pointerEvents="none"
    />
  );
});

export { TerrainPatternDefs } from './Overlays.patternDefs';
