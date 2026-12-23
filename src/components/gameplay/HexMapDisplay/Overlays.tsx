import React from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  ICombatRangeHex,
  IMovementRangeHex,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { MAP_COVER_RIM } from '@/constants/mapOverlays';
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
  hexPath,
} from './renderHelpers';

// Terrain surcharges sit off centre, leaving the route price and facing clear.
// @spec openspec/specs/tactical-map-interface/spec.md
const TERRAIN_SLOT_X = 14;
const TERRAIN_SLOT_Y = 16;
const INK = '#0a1823';
const NORMAL_ENTRY_COST = getTerrainMovementCost(undefined);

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
}: MovementCostOverlayProps): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  const cost = getTerrainMovementCost(terrain);
  const extra = cost - NORMAL_ENTRY_COST;
  if (extra <= 0) return null;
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
    `+${extra} MP above normal`,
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
      data-map-key={`cost-${costBand}`}
      data-terrain-movement-cost={cost}
      data-terrain-extra-mp={extra}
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
        {({ x, y }) => {
          const cx = x - TERRAIN_SLOT_X;
          const cy = y + TERRAIN_SLOT_Y;
          return (
            <>
              <circle
                cx={cx}
                cy={cy}
                r={8.5}
                fill={costBandFill}
                stroke={INK}
                strokeWidth={1.3}
              />
              <text
                x={cx}
                y={cy + 3.5}
                textAnchor="middle"
                fontSize={extra >= 10 ? 8 : 10}
                fontWeight="bold"
                fill={INK}
              >
                +{extra}
              </text>
            </>
          );
        }}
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
  rotationStep?: MapIsometricRotationStep;
}

export const CoverOverlay = React.memo(function CoverOverlay({
  hex,
  terrain,
  combatInfo,
  projectionExplanation,
  rotationStep = 0,
}: CoverOverlayProps): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  const terrainCoverLevel = getTerrainCoverLevel(terrain);
  const coverLevel =
    coverProjectionOverlayLevel(combatInfo) ?? terrainCoverLevel;
  if (coverLevel === CoverLevel.None) return null;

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

  const partial = coverLevel === CoverLevel.Partial;
  const center = overlayHexCenter(projection, hex);
  const rim = hexPath(
    center.x,
    center.y,
    undefined,
    partial ? (projection?.rotationStep ?? rotationStep) : undefined,
  );

  return (
    <g
      pointerEvents="none"
      data-testid={`cover-overlay-hex-${hex.q}-${hex.r}`}
      data-map-key={partial ? 'cover-partial' : 'cover-full'}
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
      <g strokeLinecap="round" strokeLinejoin="round">
        <path
          d={rim}
          fill="none"
          stroke={MAP_COVER_RIM.under}
          strokeOpacity={0.8}
          strokeWidth={4.5}
        />
        <path
          d={rim}
          fill="none"
          stroke={MAP_COVER_RIM.over}
          strokeWidth={2.25}
        />
      </g>
    </g>
  );
});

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
  aiming?: boolean;
}

export const LOSLine = React.memo(function LOSLine({
  from,
  to,
  hasLOS,
  aiming = false,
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
      data-testid={aiming ? 'cover-shot-aim-line' : undefined}
      aria-hidden="true"
      stroke={
        aiming
          ? hasLOS
            ? 'var(--tactical-text-strong)'
            : 'var(--tactical-warning)'
          : hasLOS
            ? '#22c55e'
            : '#ef4444'
      }
      strokeWidth={2}
      strokeOpacity={aiming ? 0.95 : 0.6}
      strokeDasharray={aiming ? '5 5' : hasLOS ? undefined : '4,4'}
      pointerEvents="none"
    />
  );
});

export { TerrainPatternDefs } from './Overlays.patternDefs';
