import React from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  ILocomotionLeg,
  MapProjectionMode,
} from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';

import type { IMovementTrace } from '../turnSequence/movementTraceModel';
import type { IsometricTerrainOccluderInfo } from './projection';

import { HexCell } from './HexCell';
import { MovementHoverCostBadge } from './HexCell.hoverMovementBadge';
import { MovementReachBadge } from './HexCell.movementReachBadge';
import { OverlayUpright } from './Overlays.tabletopAnchor';
import { useTabletopProjection } from './TabletopContext';

export interface RenderHexCellInput {
  readonly handleHexClick: (hex: IHexCoordinate) => void;
  readonly handleHexHover: (hex: IHexCoordinate | null) => void;
  readonly handleHexLeave: () => void;
  readonly hoverMpCost: number | undefined;
  readonly hoverUnreachable: boolean;
  readonly hoveredHex: IHexCoordinate | null;
  readonly isometricTerrainOccluderInfoByHex: ReadonlyMap<
    string,
    IsometricTerrainOccluderInfo
  >;
  readonly projectionMode: MapProjectionMode;
  readonly selectedHex: IHexCoordinate | null;
  readonly showCoordinates: boolean;
  readonly showElevationBadges: boolean;
  readonly showCombatBadges?: boolean;
  readonly elevationOrigin?: number;
  readonly tacticalMapProjectionLookup: ReadonlyMap<
    string,
    ITacticalMapHexProjection
  >;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
}

/** A hover preview replaces the ordinary price only at a reachable cell. */
function previewCost(
  projection: ITacticalMapHexProjection | undefined,
  isHovered: boolean,
  hoverMpCost: number | undefined,
): number | undefined {
  return isHovered && projection?.movement?.reachable ? hoverMpCost : undefined;
}

/**
 * The draft already shows leg and turn prices along its path. Remove reach
 * prices from those cells for both drawing and label placement. The full
 * projection still owns the hex hit path and accessible description.
 */
export function tabletopReachPrices(
  lookup: RenderHexCellInput['tacticalMapProjectionLookup'],
  legs: readonly ILocomotionLeg[] | undefined,
): RenderHexCellInput['tacticalMapProjectionLookup'] {
  if (!legs?.length || !lookup.size) return lookup;
  const prices = new Map(lookup);
  for (const leg of legs) {
    for (const hex of leg.path) prices.delete(coordToKey(hex));
  }
  return prices;
}

/**
 * Paint compact costs above the ground overlays and below unit and waypoint
 * controls.
 */
export const TabletopMovementPrices = React.memo(
  function TabletopMovementPrices({
    hexes,
    destination,
    traces,
    tacticalMapProjectionLookup,
    hoveredHex,
    hoverMpCost,
  }: Pick<
    RenderHexCellInput,
    'tacticalMapProjectionLookup' | 'hoveredHex' | 'hoverMpCost'
  > & {
    readonly hexes: readonly IHexCoordinate[];
    readonly traces?: readonly IMovementTrace[];
    /** The heading replaces this chip. Keep its label reservation. */
    readonly destination?: IHexCoordinate | null;
  }): React.ReactElement | null {
    const tabletop = useTabletopProjection();
    if (!tabletop) return null;
    // A visible route owns its shaft. Keep the price reservations so unit
    // names do not jump as the pointer moves from one destination to another.
    const crossed = new Set(
      traces?.flatMap(({ path }) => path.slice(1, -1).map(coordToKey)),
    );
    return (
      <g pointerEvents="none">
        {hexes.map((hex) => {
          const key = coordToKey(hex);
          const cell = tacticalMapProjectionLookup.get(key);
          if (
            !cell?.movement?.reachable ||
            (destination && hexEquals(destination, hex))
          )
            return null;
          const cost = previewCost(
            cell,
            !!hoveredHex && hexEquals(hoveredHex, hex),
            hoverMpCost,
          );
          if (cost === undefined && crossed.has(key)) return null;
          const props = {
            hex,
            movementInfo: cell.movement,
            projectionExplanation: cell.explanation,
            sourceReferences: cell.sourceReferences,
          };
          return (
            <OverlayUpright
              key={key}
              projection={tabletop}
              anchor={tabletop.center(hex)}
            >
              {(origin) =>
                cost === undefined ? (
                  <MovementReachBadge {...origin} {...props} compact />
                ) : (
                  <MovementHoverCostBadge
                    {...origin}
                    {...props}
                    hoverMpCost={cost}
                  />
                )
              }
            </OverlayUpright>
          );
        })}
      </g>
    );
  },
);

export function renderHexCell(
  hex: IHexCoordinate,
  {
    handleHexClick,
    handleHexHover,
    handleHexLeave,
    hoverMpCost,
    hoverUnreachable,
    hoveredHex,
    isometricTerrainOccluderInfoByHex,
    projectionMode,
    selectedHex,
    showCoordinates,
    showElevationBadges,
    showCombatBadges,
    elevationOrigin,
    tacticalMapProjectionLookup,
    terrainLookup,
  }: RenderHexCellInput,
): React.ReactElement {
  const key = coordToKey(hex);
  const projection = tacticalMapProjectionLookup.get(key);
  const movementInfo = projection?.movement;
  const pathIndex = projection?.pathIndex;
  const isometricOccluderInfo = isometricTerrainOccluderInfoByHex.get(key);
  const isSelected = selectedHex ? hexEquals(hex, selectedHex) : false;
  const isHovered = hoveredHex ? hexEquals(hex, hoveredHex) : false;
  const tacticalProjectionIntent = isSelected ? 'selected' : projection?.intent;

  return (
    <HexCell
      key={`hex-cell-${key}`}
      hex={hex}
      terrain={projection?.terrain}
      terrainLookup={terrainLookup}
      isSelected={isSelected}
      isHovered={isHovered}
      movementInfo={movementInfo}
      combatInfo={projection?.combat}
      showCombatBadges={showCombatBadges}
      combatLosBlockerFor={projection?.combatLosBlockerFor}
      isInAttackRange={projection?.inAttackRange ?? false}
      isInPath={pathIndex !== undefined}
      pathIndex={pathIndex}
      tacticalProjectionIntent={tacticalProjectionIntent}
      tacticalProjectionStatus={projection?.status}
      tacticalProjectionMovementStatus={projection?.movementStatus}
      tacticalProjectionMovementCostStatus={projection?.movementCostStatus}
      tacticalProjectionMovementCostReasons={projection?.movementCostReasons}
      tacticalProjectionMovementHazardStatus={projection?.movementHazardStatus}
      tacticalProjectionMovementHazardReasons={
        projection?.movementHazardReasons
      }
      tacticalProjectionCombatStatus={projection?.combatStatus}
      tacticalProjectionBlockedReasons={projection?.blockedReasons}
      tacticalProjectionSourceReferences={projection?.sourceReferences}
      tacticalProjectionExplanation={projection?.explanation}
      isometricOccluderInfo={isometricOccluderInfo || undefined}
      showCoordinate={showCoordinates}
      showElevationBadge={showElevationBadges}
      elevationOrigin={showElevationBadges ? elevationOrigin : undefined}
      projectionMode={projectionMode}
      hoverMpCost={previewCost(projection, isHovered, hoverMpCost)}
      isUnreachableHover={
        isHovered && hoverUnreachable && !movementInfo?.reachable
      }
      onClick={handleHexClick}
      onMouseEnter={handleHexHover}
      onMouseLeave={handleHexLeave}
    />
  );
}
