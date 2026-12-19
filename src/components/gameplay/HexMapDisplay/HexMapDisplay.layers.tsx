import React from 'react';

import type { useAnimationQueue } from '@/stores/useAnimationQueue';
import type {
  IGameEvent,
  IHexCoordinate,
  IHexTerrain,
  IUnitToken,
} from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import { HEX_SIZE } from '@/constants/hexMap';
import { GameSide } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import { coordToKey, keyToCoord } from '@/utils/gameplay/hexMath';
import { gameSideToObjectiveSide } from '@/utils/gameplay/objectives';

import type { MapInteractionState } from './useMapInteraction';

import {
  RaisedArtYield,
  useRaisedArtCoverage,
} from './HexMapDisplay.raisedArtHitPriority';
import { MovementCostOverlay, CoverOverlay } from './Overlays';
import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';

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
            stroke="#38bdf8"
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

/**
 * Per `add-scenario-objective-engine` (D6 / task 6): control-state
 * styling for objective markers. `contested` is the visually-distinct
 * style for a hex occupied by both sides; it is derived per-render
 * from token positions, never stored on the marker.
 */
const OBJECTIVE_MARKER_STYLES: Record<
  'neutral' | 'friendly' | 'enemy' | 'contested',
  { fill: string; stroke: string }
> = {
  neutral: { fill: '#94a3b8', stroke: '#475569' },
  friendly: { fill: '#22c55e', stroke: '#15803d' },
  enemy: { fill: '#ef4444', stroke: '#b91c1c' },
  contested: { fill: '#f59e0b', stroke: '#b45309' },
};

interface ObjectiveMarkersLayerProps {
  /** Objective markers keyed by canonical `"q,r"` hex key. */
  readonly objectives: Readonly<Record<string, IObjectiveMarker>>;
  /** Unit tokens — used to derive the per-render contested state. */
  readonly tokens: readonly IUnitToken[];
  /** The viewer's side; drives friendly vs. enemy styling. */
  readonly friendlySide: GameSide;
}

/**
 * Read-only SVG layer that renders every scenario objective marker.
 * Rendered above the terrain overlay and below unit tokens (D6). Each
 * marker is styled by `controlSide` (neutral / friendly / enemy) or by
 * the contested state when both sides occupy the hex. Capture markers
 * show `holdProgress` toward `holdTurnsRequired`.
 *
 * The layer NEVER mutates game state — it only reads markers + token
 * positions.
 *
 * @spec scenario-objectives — Objective Marker Rendering
 */
export function ObjectiveMarkersLayer({
  objectives,
  tokens,
  friendlySide,
}: ObjectiveMarkersLayerProps): React.ReactElement {
  const friendlyObjectiveSide = gameSideToObjectiveSide(friendlySide);
  const projection = useOverlayTabletopProjection();

  return (
    <g data-testid="objective-markers-layer">
      {Object.values(objectives).map((marker) => {
        const coord = keyToCoord(marker.hexKey);
        const center = overlayHexCenter(projection, coord);

        // Contested = both sides have at least one token on the hex.
        let hasFriendly = false;
        let hasEnemy = false;
        for (const token of tokens) {
          if (
            !isTokenVisibleToViewer(token) ||
            coordToKey(token.position) !== marker.hexKey
          )
            continue;
          if (token.side === friendlySide) hasFriendly = true;
          else hasEnemy = true;
        }
        const contested = hasFriendly && hasEnemy;

        const styleKey: 'neutral' | 'friendly' | 'enemy' | 'contested' =
          contested
            ? 'contested'
            : marker.controlSide === 'neutral'
              ? 'neutral'
              : marker.controlSide === friendlyObjectiveSide
                ? 'friendly'
                : 'enemy';
        const style = OBJECTIVE_MARKER_STYLES[styleKey];

        return (
          <g
            key={`objective-${marker.id}`}
            data-testid={`objective-marker-${marker.id}`}
            data-objective-type={marker.objectiveType}
            data-control-state={styleKey}
            pointerEvents="none"
          >
            <circle
              cx={center.x}
              cy={center.y}
              r={HEX_SIZE * 0.55}
              fill={style.fill}
              fillOpacity={0.35}
              stroke={style.stroke}
              strokeWidth={3}
            />
            <OverlayUpright projection={projection} anchor={center}>
              {({ x, y }) => (
                <>
                  <text
                    x={x}
                    y={y - HEX_SIZE * 0.1}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={HEX_SIZE * 0.4}
                    fontWeight="bold"
                    fill={style.stroke}
                  >
                    {marker.objectiveType === 'breakthrough'
                      ? '⮞'
                      : marker.objectiveType === 'defend'
                        ? '⛨'
                        : '◎'}
                  </text>
                  {marker.objectiveType === 'capture' && (
                    <text
                      x={x}
                      y={y + HEX_SIZE * 0.32}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={HEX_SIZE * 0.28}
                      fontWeight="bold"
                      fill={style.stroke}
                      data-testid={`objective-progress-${marker.id}`}
                    >
                      {marker.holdProgress}/{marker.holdTurnsRequired}
                    </text>
                  )}
                </>
              )}
            </OverlayUpright>
          </g>
        );
      })}
    </g>
  );
}

interface UnitTokensLayerProps {
  readonly orderedTokens: readonly IUnitToken[];
  readonly movementAnimationsByUnit: ReadonlyMap<string, MovementAnimation>;
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  readonly onTokenClick: (unitId: string) => void;
  readonly onTokenDoubleClick: (unitId: string) => void;
  readonly isIsometricView: boolean;
  readonly isometricOcclusionUnitIds: ReadonlySet<string>;
  readonly combatProjectionValidTargetUnitIds?: ReadonlySet<string>;
  readonly isometricOcclusionInfoByUnit?: ReadonlyMap<
    string,
    { readonly reason: string }
  >;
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
  orderedTokens,
  movementAnimationsByUnit,
  events,
  tokens,
  onTokenClick,
  onTokenDoubleClick,
  isIsometricView,
  isometricOcclusionUnitIds,
  combatProjectionValidTargetUnitIds,
  isometricOcclusionInfoByUnit,
  isometricOcclusionInfosByUnit,
  tacticalMapProjectionLookup,
}: UnitTokensLayerProps): React.ReactElement {
  const coverage = useRaisedArtCoverage(
    tacticalMapProjectionLookup,
    movementAnimationsByUnit,
  );
  return (
    <g>
      {orderedTokens.map((token) => {
        const visibilityRule = isIsometricView
          ? deriveIsometricVisibilityRule(token)
          : undefined;
        const terrainOcclusionReason = isIsometricView
          ? formatIsometricTokenOcclusionReason(
              isometricOcclusionInfosByUnit?.get(token.unitId) ??
                maybeSingleOcclusionInfo(
                  isometricOcclusionInfoByUnit?.get(token.unitId),
                ),
            )
          : undefined;

        return (
          <RaisedArtYield key={token.unitId} covered={coverage(token)}>
            <UnitTokenForType
              token={token}
              movementAnimation={movementAnimationsByUnit.get(token.unitId)}
              onClick={onTokenClick}
              onDoubleClick={onTokenDoubleClick}
              events={events}
              allTokens={tokens}
              combatProjectionValidTarget={combatProjectionValidTargetUnitIds?.has(
                token.unitId,
              )}
              isOcclusionHighlighted={
                isIsometricView &&
                (token.isSelected ||
                  isometricOcclusionUnitIds.has(token.unitId))
              }
              isometricOcclusionReason={terrainOcclusionReason}
              isometricVisibilityRule={visibilityRule}
              isometricVisibilityRuleReason={
                visibilityRule
                  ? describeIsometricVisibilityRule(visibilityRule)
                  : undefined
              }
            />
          </RaisedArtYield>
        );
      })}
    </g>
  );
}

function formatIsometricTokenOcclusionReason(
  infos: readonly { readonly reason: string }[],
): string | undefined {
  if (infos.length === 0) return undefined;
  return infos.map((info) => info.reason).join('; ');
}

function maybeSingleOcclusionInfo(
  info: { readonly reason: string } | undefined,
): readonly { readonly reason: string }[] {
  return info ? [info] : [];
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

export function TerrainOverlayLayers({
  interaction,
  hexes,
  terrainLookup,
  tacticalMapProjectionLookup,
}: TerrainOverlayLayersProps): React.ReactElement {
  const rotationStep =
    interaction.projectionMode === 'topDown'
      ? 0
      : interaction.isometricRotationStep;
  const layer = (kind: 'cover' | 'movement') =>
    hexes.map((hex) => {
      const key = coordToKey(hex);
      const projection = tacticalMapProjectionLookup?.get(key);
      const props = {
        hex,
        terrain: terrainLookup.get(key),
        projectionExplanation: projection?.explanation,
      };
      return kind === 'cover' ? (
        <CoverOverlay
          key={key}
          {...props}
          rotationStep={rotationStep}
          combatInfo={projection?.combat}
        />
      ) : (
        <MovementCostOverlay
          key={key}
          {...props}
          movementInfo={projection?.movement}
        />
      );
    });
  return (
    <>
      {interaction.showCoverOverlay && (
        <g data-testid="cover-overlay">{layer('cover')}</g>
      )}
      {interaction.showMovementOverlay && (
        <g data-testid="movement-overlay">{layer('movement')}</g>
      )}
    </>
  );
}
