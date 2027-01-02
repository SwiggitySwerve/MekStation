import React from 'react';

import type {
  IHexCoordinate,
  ITerrainFeature,
  MapProjectionMode,
} from '@/types/gameplay';
import type {
  ITacticalMapProjectionSourceReference,
  TacticalMapHexProjectionIntent,
  TacticalMapHexProjectionStatus,
} from '@/utils/gameplay/tacticalMapProjection';

import { terrainCodeNeedsInscription } from '@/components/gameplay/terrain/TerrainCartography.model';

import {
  formatElevationLabel,
  formatTerrainFeatureReferenceLabel,
  sortTerrainFeaturesForDisplay,
  terrainFeatureLevelsAttribute,
} from './HexCell.labels';
import {
  tacticalProjectionDataAttributes,
  tacticalProjectionSourceMetadata,
  tacticalProjectionSourceReferencesFor,
} from './HexMapDisplay.tacticalProjectionAttributes';
import {
  terrainCliffExitDirectionsAttributeForFeatures,
  terrainCliffExitLabelsAttributeForFeatures,
} from './HexMapDisplay.terrainMetadata';
import { ElevationOriginContext } from './TabletopContext';

const TERRAIN_ELEVATION_PROJECTION_CHANNEL = 'terrain-elevation';
/** Dark map-legend tab shared by the elevation tab and terrain inscription. */
const LEGEND_TAB_FILL = '#1e241c';
const LEGEND_TAB_OPACITY = 0.74;
const LEGEND_INK = '#f1e9d3';
/** Elevation tab: tucked under the upper-left hex edge, clear of the token. */
const ELEVATION_TAB = {
  dx: -20,
  dy: -33,
  height: 12,
  charWidth: 5.2,
  pad: 12,
  fontSize: 9,
};
/**
 * Tabletop: labels stand upright at the lifted centre, where the projected
 * top is only 26.3 units deep, so the tab centres over the upper half and
 * the inscription tucks inside the front edge.
 */
const LOWER_ELEVATION_TAB_DY = -20;
export const TABLETOP_INSCRIPTION_DY = 12;
/** Terrain inscription: a small legend line above the lower hex edge. */
export const TERRAIN_INSCRIPTION = {
  dy: 22,
  height: 9,
  charWidth: 4,
  pad: 6,
  fontSize: 7,
};
const TERRAIN_BADGES_BY_TYPE: Readonly<Record<string, string>> = {
  clear: 'CLR',
  light_woods: 'LWD',
  heavy_woods: 'HWD',
  jungle: 'JGL',
  building: 'BLDG',
  pavement: 'PAV',
  road: 'RD',
  rough: 'RGH',
  rubble: 'RBL',
  water: 'WTR',
  sand: 'SND',
  mud: 'MUD',
  snow: 'SNW',
  ice: 'ICE',
  swamp: 'SWP',
  heavy_industrial: 'IND',
  planted_field: 'PLT',
  bridge: 'BRG',
  mines: 'MIN',
  fire: 'FIR',
  smoke: 'SMK',
  trench: 'TRN',
  rampart: 'RMP',
};

interface TerrainElevationProjectionMetadata {
  readonly projectionIntent?: TacticalMapHexProjectionIntent;
  readonly projectionStatus?: TacticalMapHexProjectionStatus;
  readonly sourceReferences?: readonly ITacticalMapProjectionSourceReference[];
}

function formatTerrainBadge(terrainType: string | null): string {
  return terrainType ? (TERRAIN_BADGES_BY_TYPE[terrainType] ?? 'CLR') : 'CLR';
}

function formatTerrainBadgeFeature(feature: ITerrainFeature): string {
  const badge = formatTerrainBadge(feature.type);
  return feature.level > 1 ? `${badge}${feature.level}` : badge;
}

function formatTerrainBadgeLabel(
  displayFeatures: readonly ITerrainFeature[],
): string {
  if (displayFeatures.length === 0) return formatTerrainBadge(null);

  const visibleBadges = displayFeatures
    .slice(0, 2)
    .map(formatTerrainBadgeFeature);
  const hiddenCount = displayFeatures.length - visibleBadges.length;
  return `${visibleBadges.join('/')}${hiddenCount > 0 ? `+${hiddenCount}` : ''}`;
}

/** A badge's title text and data-tactical-* attributes for terrain elevation. */
function describeTerrainElevationProjection({
  projectionIntent,
  projectionStatus,
  sourceReferences,
}: TerrainElevationProjectionMetadata) {
  const terrainSources = tacticalProjectionSourceReferencesFor(
    sourceReferences,
    TERRAIN_ELEVATION_PROJECTION_CHANNEL,
  );
  const metadata = tacticalProjectionSourceMetadata(
    terrainSources,
    TERRAIN_ELEVATION_PROJECTION_CHANNEL,
  );
  const parts = [
    `projection channel ${TERRAIN_ELEVATION_PROJECTION_CHANNEL}`,
    `rules surface ${TERRAIN_ELEVATION_PROJECTION_CHANNEL}`,
    projectionIntent ? `intent ${projectionIntent}` : '',
    projectionStatus ? `status ${projectionStatus}` : '',
    ...terrainSources.map((reference) => reference.detail ?? reference.label),
  ].filter(Boolean);
  return {
    context: parts.join('; '),
    // Source and channel are stamped even on a tile with no references.
    attributes: {
      ...tacticalProjectionDataAttributes({
        channel: TERRAIN_ELEVATION_PROJECTION_CHANNEL,
      }),
      'data-tactical-projection-intent': projectionIntent,
      'data-tactical-projection-status': projectionStatus,
      'data-tactical-projection-sources': metadata.sourceRefs,
      'data-tactical-projection-rule-refs': metadata.ruleRefs,
    },
  };
}

/** The level as told from the chosen unit's ground; none for that level. */
export function ElevationBadge({
  x,
  y,
  hex,
  elevation,
  label: absoluteLabel,
  belowBlocker,
  projectionMode,
  projectionIntent,
  projectionStatus,
  sourceReferences,
}: {
  readonly x: number;
  readonly y: number;
  readonly hex: IHexCoordinate;
  readonly elevation: number;
  readonly label: string;
  readonly belowBlocker?: boolean;
  readonly projectionMode: MapProjectionMode;
} & TerrainElevationProjectionMetadata): React.ReactElement | null {
  const origin = React.useContext(ElevationOriginContext);
  const delta = elevation - (origin ?? 0);
  if (delta === 0) return null;
  const projection = describeTerrainElevationProjection({
    projectionIntent,
    projectionStatus,
    sourceReferences,
  });
  const label = formatElevationLabel(delta);
  const reference =
    origin === undefined ? '' : `change ${label} from level ${origin}; `;
  const title = `Elevation ${absoluteLabel} (level ${elevation}); ${reference}${projection.context}`;
  const elevationSign =
    delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'zero';
  const tabWidth = ELEVATION_TAB.pad + label.length * ELEVATION_TAB.charWidth;
  const tabletop = projectionMode === 'tabletop';
  const tabX = tabletop ? x - tabWidth / 2 : x + ELEVATION_TAB.dx;
  // A line-of-sight blocker occupies the upper edge in either projection.
  const tabY =
    y + (tabletop || belowBlocker ? LOWER_ELEVATION_TAB_DY : ELEVATION_TAB.dy);
  return (
    <g
      pointerEvents="none"
      data-testid={`hex-elevation-label-${hex.q}-${hex.r}`}
      role="img"
      aria-label={title}
      data-elevation-label={label}
      data-elevation-value={elevation}
      data-elevation-delta={origin === undefined ? undefined : delta}
      data-elevation-sign={elevationSign}
      data-projection-mode={projectionMode}
      {...projection.attributes}
    >
      <title>{title}</title>
      <rect
        x={tabX}
        y={tabY}
        width={tabWidth}
        height={ELEVATION_TAB.height}
        rx={2}
        fill={LEGEND_TAB_FILL}
        opacity={LEGEND_TAB_OPACITY}
      />
      <path
        d={
          delta > 0
            ? `M${tabX + 2.5},${tabY + 8.5} L${tabX + 5.25},${tabY + 3.5} L${tabX + 8},${tabY + 8.5} Z`
            : `M${tabX + 2.5},${tabY + 3.5} L${tabX + 5.25},${tabY + 8.5} L${tabX + 8},${tabY + 3.5} Z`
        }
        fill={LEGEND_INK}
        opacity={0.8}
      />
      <text
        x={tabX + 10}
        y={tabY + 9.2}
        textAnchor="start"
        fontSize={ELEVATION_TAB.fontSize}
        fontWeight={600}
        fill={LEGEND_INK}
      >
        {label}
      </text>
    </g>
  );
}

export function TerrainBadge({
  x,
  y,
  hex,
  terrainFeatures,
  projectionMode,
  projectionIntent,
  projectionStatus,
  sourceReferences,
}: {
  readonly x: number;
  readonly y: number;
  readonly hex: IHexCoordinate;
  readonly terrainFeatures: readonly ITerrainFeature[];
  readonly projectionMode: MapProjectionMode;
} & TerrainElevationProjectionMetadata): React.ReactElement {
  const displayFeatures = sortTerrainFeaturesForDisplay(terrainFeatures);
  const displayTypes = displayFeatures.map((feature) => feature.type);
  const label = formatTerrainBadgeLabel(displayFeatures);
  const projection = describeTerrainElevationProjection({
    projectionIntent,
    projectionStatus,
    sourceReferences,
  });
  const title = `Terrain ${formatTerrainFeatureReferenceLabel(
    displayFeatures,
  )}; ${projection.context}`;
  const inscribed = terrainCodeNeedsInscription(displayFeatures);
  const width =
    label.length * TERRAIN_INSCRIPTION.charWidth + TERRAIN_INSCRIPTION.pad;
  const inscriptionDy =
    projectionMode === 'tabletop'
      ? TABLETOP_INSCRIPTION_DY
      : TERRAIN_INSCRIPTION.dy;

  return (
    <g
      pointerEvents="none"
      data-testid={`hex-terrain-label-${hex.q}-${hex.r}`}
      role="img"
      aria-label={title}
      data-terrain-badge={label}
      data-terrain-badge-display={inscribed ? 'inscribed' : 'art'}
      data-terrain-features={
        displayTypes.length > 0 ? displayTypes.join(',') : 'clear'
      }
      data-terrain-feature-levels={terrainFeatureLevelsAttribute(
        displayFeatures,
      )}
      data-terrain-cliff-exits={terrainCliffExitDirectionsAttributeForFeatures(
        displayFeatures,
      )}
      data-terrain-cliff-exit-labels={terrainCliffExitLabelsAttributeForFeatures(
        displayFeatures,
      )}
      data-terrain-feature-count={displayTypes.length}
      data-projection-mode={projectionMode}
      {...projection.attributes}
    >
      <title>{title}</title>
      {/* Retain the code for inspection. Hidden SVG text would still incur
          glyph layout on every camera change, once per illustrated tile. */}
      {inscribed ? (
        <g data-terrain-badge-ink="">
          <rect
            x={x - width / 2}
            y={y + inscriptionDy}
            width={width}
            height={TERRAIN_INSCRIPTION.height}
            rx={2}
            fill={LEGEND_TAB_FILL}
            opacity={LEGEND_TAB_OPACITY}
          />
          <text
            x={x}
            y={y + inscriptionDy + 6.8}
            textAnchor="middle"
            fontSize={TERRAIN_INSCRIPTION.fontSize}
            fontWeight={600}
            letterSpacing={0.3}
            fill={LEGEND_INK}
          >
            {label}
          </text>
        </g>
      ) : (
        <desc>{label}</desc>
      )}
    </g>
  );
}

export function HeatBadge({
  x,
  y,
  hex,
  heatGenerated,
  movementOptionHeats,
}: {
  readonly x: number;
  readonly y: number;
  readonly hex: IHexCoordinate;
  readonly heatGenerated?: number;
  readonly movementOptionHeats?: string;
}): React.ReactElement | null {
  if (!heatGenerated) return null;
  const title = movementOptionHeats
    ? `Max movement heat +${heatGenerated}; options ${movementOptionHeats}`
    : `Heat generated +${heatGenerated}`;
  return (
    <g
      pointerEvents="none"
      data-testid={`hex-heat-badge-${hex.q}-${hex.r}`}
      aria-label={title}
      data-heat-generated={heatGenerated}
      data-movement-option-heats={movementOptionHeats}
    >
      <title>{title}</title>
      <rect
        x={x + 3}
        y={y + 20}
        width={26}
        height={12}
        rx={3}
        fill="#c2410c"
        opacity={0.9}
      />
      <text
        x={x + 16}
        y={y + 29}
        textAnchor="middle"
        fontSize={8}
        fontWeight="bold"
        fill="#fff7ed"
      >
        +{heatGenerated}H
      </text>
    </g>
  );
}
