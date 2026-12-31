import React from 'react';

import type { useAnimationQueue } from '@/stores/useAnimationQueue';
import type {
  IGameEvent,
  IHexCoordinate,
  IHexTerrain,
  IUnitToken,
} from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_SENSOR_EDGE } from '@/constants/mapOverlays';
import { plural } from '@/utils/formatting/plural';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { MapInteractionState } from './useMapInteraction';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import {
  RaisedArtYield,
  useRaisedArtCoverage,
} from './HexMapDisplay.raisedArtHitPriority';
import { HexStackBadges } from './HexStackBadges';
import { MovementCostOverlay, CoverOverlay } from './Overlays';
import {
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { isIsometricProjection } from './projection';

type AnimationState = ReturnType<typeof useAnimationQueue.getState>['active'];
type MovementAnimation = AnimationState[number];

interface SensorRingsLayerProps {
  readonly orderedTokens: readonly IUnitToken[];
}

interface SensorRingProjection {
  readonly sensorRange: number;
  readonly displayPosition: IHexCoordinate;
  readonly positionSource: 'current' | 'last-known';
  readonly fogStatus: 'visible' | NonNullable<IUnitToken['fogStatus']>;
}

/**
 * The single owner of whether a sensor ring is drawn and where. Null when
 * the unit has no sensor range or the viewer knows no hex for it.
 */
function deriveSensorRingProjection(
  token: IUnitToken,
): SensorRingProjection | null {
  const sensorRange = token.sensorRange;
  if (!(sensorRange != null && sensorRange > 0)) return null;
  const displayPosition = viewerKnownTokenPosition(token);
  if (!displayPosition) return null;
  return isTokenVisibleToViewer(token)
    ? {
        sensorRange,
        displayPosition,
        positionSource: 'current',
        fogStatus: token.fogStatus ?? 'visible',
      }
    : {
        sensorRange,
        displayPosition,
        positionSource: 'last-known',
        fogStatus: 'lastKnown',
      };
}

/** True when the viewer may see this token's sensor ring. */
export function isSensorRingDisplayable(token: IUnitToken): boolean {
  return deriveSensorRingProjection(token) !== null;
}

function describeSensorRing(
  token: IUnitToken,
  projection: SensorRingProjection,
): string {
  const { sensorRange } = projection;
  return [
    `${isTokenVisibleToViewer(token) ? token.name : 'Unknown contact'} sensor ring`,
    `range ${plural(sensorRange, 'hex', 'hexes')}`,
    `displayed at ${coordToKey(projection.displayPosition)}`,
    isTokenVisibleToViewer(token)
      ? `source ${coordToKey(token.position)}`
      : null,
    `position source ${projection.positionSource}`,
    `visibility ${projection.fogStatus}`,
  ]
    .filter((part): part is string => part !== null)
    .join('; ');
}

export function SensorRingsLayer({
  orderedTokens,
}: SensorRingsLayerProps): React.ReactElement {
  const tabletop = useOverlayTabletopProjection();
  return (
    <g data-testid="sensor-rings-layer">
      {orderedTokens.map((token) => {
        const projection = deriveSensorRingProjection(token);
        if (!projection) return null;
        const { sensorRange } = projection;
        // A ground ring: the lifted centre translates the ring and the
        // parent transform foreshortens it with the board.
        const center = overlayHexCenter(tabletop, projection.displayPosition);
        const radius = sensorRange * HEX_SIZE * 1.5;
        const description = describeSensorRing(token, projection);
        return (
          <circle
            key={`sensor-${token.unitId}`}
            data-testid={`sensor-ring-${token.unitId}`}
            role="img"
            aria-label={description}
            data-sensor-range-hexes={sensorRange}
            data-sensor-radius-px={radius}
            data-sensor-display-position={coordToKey(
              projection.displayPosition,
            )}
            data-sensor-source-position={
              isTokenVisibleToViewer(token)
                ? coordToKey(token.position)
                : undefined
            }
            data-sensor-position-source={projection.positionSource}
            data-sensor-fog-status={projection.fogStatus}
            cx={center.x}
            cy={center.y}
            r={radius}
            fill="none"
            stroke={MAP_SENSOR_EDGE}
            data-map-key="sensors"
            strokeWidth={2}
            strokeDasharray="8 6"
            opacity={0.45}
            pointerEvents="none"
          />
        );
      })}
    </g>
  );
}

interface UnitTokensLayerProps {
  readonly wreckage?: React.ReactElement | null;
  readonly wreckIds?: ReadonlySet<string>;
  readonly orderedTokens: readonly IUnitToken[];
  readonly movementAnimationsByUnit: ReadonlyMap<string, MovementAnimation>;
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  readonly onTokenClick: (unitId: string) => void;
  readonly onTokenDoubleClick: (unitId: string) => void;
  readonly isIsometricView: boolean;
  readonly isometricOcclusionUnitIds: ReadonlySet<string>;
  readonly combatProjectionValidTargetUnitIds?: ReadonlySet<string>;
  readonly isometricOcclusionInfosByUnit?: ReadonlyMap<
    string,
    readonly { readonly reason: string }[]
  >;
  /** Cell projections: their legal destinations outrank raised artwork. */
  readonly tacticalMapProjectionLookup?: ReadonlyMap<
    string,
    ITacticalMapHexProjection
  >;
}

function deriveIsometricVisibilityRule(
  token: IUnitToken,
): 'hidden' | 'lastKnown' | undefined {
  if (token.fogStatus === 'hidden') return 'hidden';
  if (token.fogStatus === 'lastKnown') return 'lastKnown';
  return undefined;
}

function describeIsometricVisibilityRule(rule: 'hidden' | 'lastKnown'): string {
  return rule === 'hidden'
    ? 'Hidden contact is limited by fog or visibility rules'
    : 'Last known contact is limited to stale visibility information';
}

export function UnitTokensLayer({
  wreckage,
  wreckIds,
  orderedTokens,
  movementAnimationsByUnit,
  events,
  tokens,
  onTokenClick,
  onTokenDoubleClick,
  isIsometricView,
  isometricOcclusionUnitIds,
  combatProjectionValidTargetUnitIds,
  isometricOcclusionInfosByUnit,
  tacticalMapProjectionLookup,
}: UnitTokensLayerProps): React.ReactElement {
  const finished = !!useBattleSurface()?.finished;
  const coverage = useRaisedArtCoverage(
    tacticalMapProjectionLookup,
    movementAnimationsByUnit,
  );
  // Keep each token's React key through destruction. The wreck art covers
  // its own token, then living units paint over any adjacent debris.
  const dead: React.ReactElement[] = [];
  const living: React.ReactElement[] = [];
  for (const token of orderedTokens) {
    const visibilityRule = isIsometricView
      ? deriveIsometricVisibilityRule(token)
      : undefined;
    const terrainOcclusionReason = isIsometricView
      ? formatIsometricTokenOcclusionReason(
          isometricOcclusionInfosByUnit?.get(token.unitId) ?? [],
        )
      : undefined;

    const layer = wreckIds?.has(token.unitId) ? dead : living;
    layer.push(
      <RaisedArtYield key={`unit-${token.unitId}`} covered={coverage(token)}>
        <UnitTokenForType
          token={token}
          finished={finished}
          movementAnimation={movementAnimationsByUnit.get(token.unitId)}
          onClick={onTokenClick}
          onDoubleClick={onTokenDoubleClick}
          events={events}
          allTokens={tokens}
          combatProjectionValidTarget={combatProjectionValidTargetUnitIds?.has(
            token.unitId,
          )}
          isOcclusionHighlighted={
            !finished &&
            isIsometricView &&
            (token.isSelected || isometricOcclusionUnitIds.has(token.unitId))
          }
          isometricOcclusionReason={terrainOcclusionReason}
          isometricVisibilityRule={visibilityRule}
          isometricVisibilityRuleReason={
            visibilityRule
              ? describeIsometricVisibilityRule(visibilityRule)
              : undefined
          }
        />
      </RaisedArtYield>,
    );
  }
  return (
    <g>
      {[...dead, wreckage, ...living]}
      <HexStackBadges />
    </g>
  );
}

function formatIsometricTokenOcclusionReason(
  infos: readonly { readonly reason: string }[],
): string | undefined {
  if (infos.length === 0) return undefined;
  return infos.map((info) => info.reason).join('; ');
}

interface TerrainOverlayLayersProps {
  readonly interaction: MapInteractionState;
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly tacticalMapProjectionLookup?: ReadonlyMap<
    string,
    ITacticalMapHexProjection
  >;
}

function renderCoverMark(
  hex: IHexCoordinate,
  {
    interaction,
    terrainLookup,
    tacticalMapProjectionLookup,
  }: Omit<TerrainOverlayLayersProps, 'hexes'>,
): React.ReactElement {
  const key = coordToKey(hex);
  const projection = tacticalMapProjectionLookup?.get(key);
  return (
    <CoverOverlay
      key={key}
      hex={hex}
      terrain={terrainLookup.get(key)}
      projectionExplanation={projection?.explanation}
      rotationStep={
        interaction.projectionMode === 'topDown'
          ? 0
          : interaction.isometricRotationStep
      }
      combatInfo={projection?.combat}
    />
  );
}

/**
 * The isometric scene sorts hexes and units together by depth, so a cover
 * mark is painted with its own hex. A layer over the whole scene would cross
 * the unit codes and facing markers.
 */
export function withSceneCover(
  renderHexCell: (hex: IHexCoordinate) => React.ReactElement,
  options: Omit<TerrainOverlayLayersProps, 'hexes'>,
): (hex: IHexCoordinate) => React.ReactElement {
  if (!options.interaction.showCoverOverlay) return renderHexCell;
  return (hex) => (
    <>
      {renderHexCell(hex)}
      {renderCoverMark(hex, options)}
    </>
  );
}

export function TerrainOverlayLayers(
  props: TerrainOverlayLayersProps,
): React.ReactElement {
  const { interaction, hexes, terrainLookup, tacticalMapProjectionLookup } =
    props;
  return (
    <>
      {interaction.showCoverOverlay &&
        !isIsometricProjection(interaction.projectionMode) && (
          <g data-testid="cover-overlay">
            {hexes.map((hex) => renderCoverMark(hex, props))}
          </g>
        )}
      {interaction.showMovementOverlay && (
        <g data-testid="movement-overlay">
          {hexes.map((hex) => {
            const key = coordToKey(hex);
            const projection = tacticalMapProjectionLookup?.get(key);
            return (
              <MovementCostOverlay
                key={key}
                hex={hex}
                terrain={terrainLookup.get(key)}
                projectionExplanation={projection?.explanation}
                movementInfo={projection?.movement}
              />
            );
          })}
        </g>
      )}
    </>
  );
}
