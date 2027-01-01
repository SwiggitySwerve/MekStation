import React from 'react';

import type {
  ICombatRangeHex,
  IHexCoordinate,
  IMovementRangeHex,
  IHexTerrain,
  MapProjectionMode,
} from '@/types/gameplay';
import type { ITacticalMapCombatLosBlockerReference } from '@/utils/gameplay/tacticalMapProjection';

import { TERRAIN_GRID_STROKE } from '@/components/gameplay/terrain/TerrainArtLayer.layers';
import { HEX_COLORS } from '@/constants/hexMap';
import { MovementType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { HexTacticalProjectionProps } from './HexCell.overlayAttributes';

import { TabletopTile } from '../tabletop/TabletopTile';
import { HexCellBadgeStack } from './HexCell.badgeStack';
import {
  IsometricElevationStack,
  getIsometricElevationStackMetrics,
} from './HexCell.isometricStack';
import { formatElevationLabel } from './HexCell.labels';
import {
  HexCellCoordinateLabel,
  HexCellIsometricOccluderHighlight,
  HexCellMovementEncodingLayers,
  HexCellOverlayLayer,
  HexCellTerrainArtLayer,
} from './HexCell.layers';
import { deriveHexOverlayState } from './HexCell.overlayModel';
import { buildHexCellRenderModel } from './HexCell.renderModel';
import {
  isIsometricProjection,
  type IsometricTerrainOccluderInfo,
} from './projection';
import { hexToPixel, hexPath, getTerrainFill } from './renderHelpers';
import {
  useFlatProjection,
  useTabletopOccupied,
  useTabletopProjection,
} from './TabletopContext';
import { useMapFillStrengths } from './useMapFillStrengths';

const EMPTY_TERRAIN_LOOKUP: ReadonlyMap<string, IHexTerrain> = new Map();

/** Tabletop labels stand upright at the lifted centre; legacy adds no node. */
function UprightAnchor({
  transform,
  children,
}: {
  readonly transform?: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return transform ? <g transform={transform}>{children}</g> : <>{children}</>;
}

function isJumpRangeTile(movementInfo?: IMovementRangeHex): boolean {
  return (
    movementInfo?.reachable === true &&
    movementInfo.movementType === MovementType.Jump
  );
}

function isRunRangeTile(movementInfo?: IMovementRangeHex): boolean {
  return (
    movementInfo?.reachable === true &&
    (movementInfo.movementType === MovementType.Run ||
      movementInfo.movementType === MovementType.Sprint ||
      movementInfo.movementType === MovementType.Evade)
  );
}

function isBlockedMovementTile(movementInfo?: IMovementRangeHex): boolean {
  return movementInfo !== undefined && movementInfo.reachable === false;
}

function hasRenderableIsometricOccluder(
  isIsometricTile: boolean,
  isometricOccluderInfo?: IsometricTerrainOccluderInfo,
): isometricOccluderInfo is IsometricTerrainOccluderInfo {
  return (
    isIsometricTile &&
    isometricOccluderInfo !== undefined &&
    isometricOccluderInfo.occludedUnitIds.length > 0
  );
}

export interface HexCellProps extends HexTacticalProjectionProps {
  hex: IHexCoordinate;
  terrain?: IHexTerrain;
  /**
   * The terrain art layer needs access to neighbor elevations to render contour
   * edges and to keep the visual-key lookup consistent with the parent map.
   * `HexMapDisplay` already maintains this Map; `HexCell` threads it through to
   * `TerrainArtLayer` without re-deriving it per cell.
   *
   * Optional: when omitted, the cell renders without terrain art, as a
   * flat polygon.
   */
  terrainLookup?: ReadonlyMap<string, IHexTerrain>;
  isSelected: boolean;
  isHovered: boolean;
  movementInfo?: IMovementRangeHex;
  combatInfo?: ICombatRangeHex;
  showCombatBadges?: boolean;
  combatLosBlockerFor?: readonly ITacticalMapCombatLosBlockerReference[];
  isInAttackRange: boolean;
  isInPath: boolean;
  pathIndex?: number;
  isometricOccluderInfo?: IsometricTerrainOccluderInfo;
  showCoordinate: boolean;
  showElevationBadge?: boolean;
  elevationOrigin?: number;
  projectionMode?: MapProjectionMode;
  /**
   * When the user hovers a reachable hex the destination tile shows the
   * cumulative MP cost in a readable badge. We pass the MP cost explicitly
   * (rather than lifting it off `movementInfo`) because the path-preview
   * feature must display the number even when the hovered tile is the path
   * terminus with pathHighlight overlay.
   */
  hoverMpCost?: number;
  /**
   * True while the user hovers this hex and it is outside the reachable
   * set. The cell only marks itself with `data-unreachable`; the parent
   * `HexMapDisplay` renders the "Unreachable" tooltip.
   */
  isUnreachableHover?: boolean;
  /**
   * The click/hover callbacks receive the cell's own `hex` so the parent
   * can pass ONE referentially stable handler to every cell. Fresh per-hex
   * closures would defeat this component's `React.memo` on every camera
   * pan/zoom event.
   */
  onClick: (hex: IHexCoordinate) => void;
  onMouseEnter: (hex: IHexCoordinate) => void;
  onMouseLeave: () => void;
}

/** Reads where units stand apart from the cell: one move changes the set for
 * every hex, but the art of only the hexes left and entered. */
function OccupiedTile(
  props: Omit<React.ComponentProps<typeof TabletopTile>, 'occupied'>,
): React.ReactElement {
  const occupied = useTabletopOccupied().has(coordToKey(props.hex));
  return <TabletopTile {...props} occupied={occupied} />;
}

export const HexCell = React.memo(function HexCell({
  hex,
  terrain,
  terrainLookup,
  isSelected,
  isHovered,
  movementInfo,
  combatInfo,
  showCombatBadges = true,
  combatLosBlockerFor,
  isInAttackRange,
  isInPath,
  pathIndex,
  tacticalProjectionIntent,
  tacticalProjectionStatus,
  tacticalProjectionMovementStatus,
  tacticalProjectionMovementCostStatus,
  tacticalProjectionMovementCostReasons,
  tacticalProjectionMovementHazardStatus,
  tacticalProjectionMovementHazardReasons,
  tacticalProjectionCombatStatus,
  tacticalProjectionBlockedReasons,
  tacticalProjectionSourceReferences,
  tacticalProjectionExplanation,
  isometricOccluderInfo,
  showCoordinate,
  showElevationBadge = true,
  elevationOrigin,
  projectionMode = 'topDown',
  hoverMpCost,
  isUnreachableHover,
  onClick,
  onMouseEnter,
  onMouseLeave,
}: HexCellProps): React.ReactElement {
  const { x, y } = hexToPixel(hex);
  const pathD = hexPath(x, y);
  // Tabletop: the whole cell rides the lifted offset (applied before the
  // board affine); tile art draws around the axial centre beneath it.
  const tabletopProjection = useTabletopProjection();
  const flat = useFlatProjection();
  const tabletop = projectionMode === 'tabletop' ? tabletopProjection : null;
  const tabletopOffset = tabletop?.offset(hex);
  // Screen-upright anchor at the lifted centre for labels and badges.
  const uprightPlane = tabletop ?? flat;
  const uprightAnchor = uprightPlane
    ? `translate(${x} ${y}) ${uprightPlane.upright}`
    : undefined;
  const labelX = uprightAnchor ? 0 : x;
  const labelY = uprightAnchor ? 0 : y;

  const terrainFill = getTerrainFill(terrain);
  const terrainFeatures = terrain?.features ?? [];
  const elevation = terrain?.elevation ?? 0;
  const elevationLabel = formatElevationLabel(elevation);
  const isIsometricTile = isIsometricProjection(projectionMode);
  const elevationStackMetrics = getIsometricElevationStackMetrics({
    isIsometricTile,
    elevation,
    terrainFeatures,
  });

  const strengths = useMapFillStrengths();
  const overlayState = deriveHexOverlayState({
    combatInfo,
    strengths,
    isHovered,
    isInAttackRange,
    isInPath,
    isSelected,
    movementInfo,
    tacticalProjectionCombatStatus,
    tacticalProjectionSourceReferences,
  });
  const hasOverlay = overlayState.hasOverlay;
  const overlayOpacity = overlayState.opacity;

  const isLegacyAttackRangeFallback = overlayState.isLegacyAttackRangeFallback;
  const isJumpTile = isJumpRangeTile(movementInfo);
  const isRunTile = isRunRangeTile(movementInfo);
  const isBlockedTile = isBlockedMovementTile(movementInfo);
  const isIsometricOccluder = hasRenderableIsometricOccluder(
    isIsometricTile,
    isometricOccluderInfo,
  );
  const occluderElevationLabel = isIsometricOccluder
    ? formatElevationLabel(isometricOccluderInfo.occluderElevation)
    : elevationLabel;
  const occludedUnitIds = isIsometricOccluder
    ? isometricOccluderInfo.occludedUnitIds.join(',')
    : undefined;
  const occlusionReasons = isIsometricOccluder
    ? isometricOccluderInfo.reasons.join('|')
    : undefined;
  const occluderLabel = isIsometricOccluder
    ? `; occludes units ${occludedUnitIds}`
    : '';

  /*
   * The terrain art layer renders BENEATH the hex polygon. When art is present
   * the polygon fill becomes transparent so the art shows through, but the
   * polygon keeps its grid stroke AND stays the primary hit-test target
   * (pointer events fire on the polygon via the enclosing <g>). When
   * `terrainLookup` is absent we fall back to a flat terrain color.
   */
  const hasTerrainArt = Boolean(terrainLookup);
  const polygonFill = hasTerrainArt ? 'transparent' : terrainFill;
  const {
    hexLabel,
    movementOptions,
    overlayAttributes,
    rootAttributes,
    terrainType,
  } = buildHexCellRenderModel({
    combatInfo,
    combatLosBlockerFor,
    elevation,
    elevationLabel,
    elevationStackMetrics,
    hex,
    isIsometricOccluder,
    isUnreachableHover,
    movementInfo,
    occludedUnitIds,
    occluderElevation: isIsometricOccluder
      ? isometricOccluderInfo.occluderElevation
      : undefined,
    occluderLabel,
    occlusionReasons,
    overlayState,
    pathIndex,
    tacticalProjectionBlockedReasons,
    tacticalProjectionCombatStatus,
    tacticalProjectionExplanation,
    tacticalProjectionIntent,
    tacticalProjectionMovementCostReasons,
    tacticalProjectionMovementCostStatus,
    tacticalProjectionMovementHazardReasons,
    tacticalProjectionMovementHazardStatus,
    tacticalProjectionMovementStatus,
    tacticalProjectionSourceReferences,
    tacticalProjectionStatus,
    terrain,
  });

  return (
    <g
      // Arrow wrappers here are BELOW the memo boundary, so they are
      // re-created only when this cell genuinely re-renders — the
      // parent's handler props stay referentially stable.
      onClick={() => onClick(hex)}
      onMouseEnter={() => onMouseEnter(hex)}
      onMouseLeave={onMouseLeave}
      style={{ cursor: 'pointer' }}
      transform={
        tabletopOffset
          ? `translate(${tabletopOffset.x} ${tabletopOffset.y})`
          : undefined
      }
      {...rootAttributes}
    >
      <title>{hexLabel}</title>
      {tabletop ? (
        <g transform={`translate(${x} ${y})`}>
          <OccupiedTile
            hex={hex}
            terrain={terrain}
            terrainLookup={terrainLookup ?? EMPTY_TERRAIN_LOOKUP}
            projection={tabletop}
          />
        </g>
      ) : (
        <>
          <IsometricElevationStack
            x={x}
            y={y}
            hex={hex}
            stackMetrics={elevationStackMetrics}
            isometricOccluderInfo={
              isIsometricOccluder ? isometricOccluderInfo : undefined
            }
          />
          <HexCellTerrainArtLayer
            hex={hex}
            terrain={terrain}
            terrainLookup={terrainLookup}
          />
        </>
      )}
      <path
        d={pathD}
        fill={tabletop ? 'transparent' : polygonFill}
        stroke={
          tabletop
            ? 'none'
            : hasTerrainArt
              ? TERRAIN_GRID_STROKE.color
              : HEX_COLORS.gridLine
        }
        strokeOpacity={hasTerrainArt ? TERRAIN_GRID_STROKE.opacity : undefined}
        strokeWidth={hasTerrainArt ? TERRAIN_GRID_STROKE.width : 1}
        pointerEvents="all"
        data-terrain={terrainType}
      />
      <HexCellOverlayLayer
        hex={hex}
        pathD={pathD}
        hasOverlay={hasOverlay}
        paint={overlayState.paint}
        overlayOpacity={overlayOpacity}
        overlayAttributes={overlayAttributes}
        isLegacyAttackRangeFallback={isLegacyAttackRangeFallback}
      />
      <HexCellMovementEncodingLayers
        hex={hex}
        pathD={pathD}
        isJumpTile={isJumpTile}
        isRunTile={isRunTile}
        isBlockedTile={isBlockedTile}
        isInPath={isInPath}
      />
      <HexCellIsometricOccluderHighlight
        hex={hex}
        x={x}
        y={y}
        pathD={pathD}
        isIsometricOccluder={isIsometricOccluder}
        isometricOccluderInfo={isometricOccluderInfo}
        occludedUnitIds={occludedUnitIds}
        occlusionReasons={occlusionReasons}
        occluderElevationLabel={occluderElevationLabel}
      />
      <UprightAnchor transform={uprightAnchor}>
        <HexCellCoordinateLabel
          hex={hex}
          x={labelX}
          y={labelY}
          showCoordinate={showCoordinate}
        />
        <HexCellBadgeStack
          x={labelX}
          y={labelY}
          hex={hex}
          elevation={elevation}
          elevationLabel={elevationLabel}
          elevationOrigin={elevationOrigin}
          terrainFeatures={terrainFeatures}
          showElevationBadge={showElevationBadge}
          projectionMode={projectionMode}
          movementInfo={movementInfo}
          movementOptions={movementOptions}
          hoverMpCost={hoverMpCost}
          pathIndex={pathIndex}
          combatInfo={showCombatBadges ? combatInfo : undefined}
          combatLosBlockerFor={
            showCombatBadges ? combatLosBlockerFor : undefined
          }
          tacticalProjectionIntent={tacticalProjectionIntent}
          tacticalProjectionStatus={tacticalProjectionStatus}
          tacticalProjectionMovementStatus={tacticalProjectionMovementStatus}
          tacticalProjectionMovementCostStatus={
            tacticalProjectionMovementCostStatus
          }
          tacticalProjectionMovementCostReasons={
            tacticalProjectionMovementCostReasons
          }
          tacticalProjectionMovementHazardStatus={
            tacticalProjectionMovementHazardStatus
          }
          tacticalProjectionMovementHazardReasons={
            tacticalProjectionMovementHazardReasons
          }
          tacticalProjectionCombatStatus={tacticalProjectionCombatStatus}
          tacticalProjectionBlockedReasons={tacticalProjectionBlockedReasons}
          tacticalProjectionSourceReferences={
            tacticalProjectionSourceReferences
          }
          tacticalProjectionExplanation={tacticalProjectionExplanation}
        />
      </UprightAnchor>
    </g>
  );
});
