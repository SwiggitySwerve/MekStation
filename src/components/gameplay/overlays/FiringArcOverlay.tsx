import React, { useMemo } from 'react';

import type {
  IOverlayPoint,
  ITabletopOverlayProjection,
} from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import type { ICombatRangeHex, IHexCoordinate } from '@/types/gameplay';
import type {
  ArcClassifierUnit,
  ArcMapBounds,
  UiFiringArc,
} from '@/utils/overlays/arcClassifier';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import { rotateMapPoint } from '@/components/gameplay/HexMapDisplay/projection';
import { hexPath } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { useTabletopScale } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { useMapFillStrengths } from '@/components/gameplay/HexMapDisplay/useMapFillStrengths';
import { MAP_ARC_PAINT, MAP_FRONT_EDGE } from '@/constants/mapOverlays';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import { classifyFiringArcHexes } from '@/utils/overlays/arcClassifier';

import { areaBoundary } from './areaBoundary';
import {
  firingArcCombatProjectionAttributes,
  firingArcCombatProjectionSummary,
} from './FiringArcOverlay.combatProjection';
import { buildRepresentativeArcKeySet } from './FiringArcOverlay.labels';

export interface FiringArcOverlayProps {
  readonly unit: ArcClassifierUnit | null;
  readonly hexes: readonly IHexCoordinate[];
  readonly maxRange: number;
  readonly mapHexes?: ArcMapBounds;
  readonly enabled?: boolean;
  readonly visibleArcs?: readonly UiFiringArc[];
  readonly combatProjectionLookup?: ReadonlyMap<string, ICombatRangeHex>;
  readonly zoom?: number;
  readonly labelZoomThreshold?: number;
  readonly testId?: string;
  /**
   * Quiet presentation for when another layer (the movement range) owns the
   * cell colours: no fills or text badges, only the directional shape on each
   * arc's representative hexes, at every zoom.
   */
  readonly subdued?: boolean;
  /** Keep the front edge legible when sight owns the ground colour. */
  readonly outlineFront?: boolean;
}

interface ArcStyle {
  readonly paint: keyof typeof MAP_ARC_PAINT;
  readonly label: string;
  readonly shortLabel: string;
}

const ARC_STYLES: Record<Exclude<UiFiringArc, 'out-of-arc'>, ArcStyle> = {
  front: { paint: 'front', label: 'Front arc', shortLabel: 'FRONT' },
  'left-side': { paint: 'side', label: 'Left side arc', shortLabel: 'L ARC' },
  'right-side': { paint: 'side', label: 'Right side arc', shortLabel: 'R ARC' },
  rear: { paint: 'rear', label: 'Rear arc', shortLabel: 'REAR' },
};

const DEFAULT_LABEL_ZOOM_THRESHOLD = 0.75;
const ARC_BADGE_FONT_SIZE = 8;
const MIN_TABLETOP_BADGE_PX = 9;

function coordsEqual(
  left: IHexCoordinate | null | undefined,
  right: IHexCoordinate | null | undefined,
): boolean {
  if (!left || !right) return left === right;
  return hexEquals(left, right);
}

function coordListEqual(
  left: readonly IHexCoordinate[],
  right: readonly IHexCoordinate[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((coord, index) => hexEquals(coord, right[index]));
}

function arcListEqual(
  left: readonly UiFiringArc[] | undefined,
  right: readonly UiFiringArc[] | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return left === right;
  if (left.length !== right.length) return false;
  return left.every((arc, index) => arc === right[index]);
}

function isCoordinateBounds(
  bounds: ArcMapBounds,
): bounds is readonly IHexCoordinate[] {
  return Array.isArray(bounds);
}

function mapBoundsKeys(bounds: ArcMapBounds): readonly string[] {
  if (isCoordinateBounds(bounds)) {
    return bounds.map(coordToKey);
  }
  return Array.from(bounds);
}

function mapBoundsEqual(
  left: ArcMapBounds | undefined,
  right: ArcMapBounds | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return left === right;

  const leftKeys = mapBoundsKeys(left);
  const rightKeys = mapBoundsKeys(right);

  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => key === rightKeys[index]);
}

function unitsEqual(
  left: ArcClassifierUnit | null,
  right: ArcClassifierUnit | null,
): boolean {
  if (!left || !right) return left === right;
  return (
    coordsEqual(left.coord, right.coord) &&
    left.facing === right.facing &&
    left.unitId === right.unitId &&
    left.prone === right.prone
  );
}

export function areFiringArcOverlayPropsEqual(
  previous: FiringArcOverlayProps,
  next: FiringArcOverlayProps,
): boolean {
  return (
    unitsEqual(previous.unit, next.unit) &&
    coordListEqual(previous.hexes, next.hexes) &&
    previous.maxRange === next.maxRange &&
    previous.enabled === next.enabled &&
    previous.testId === next.testId &&
    previous.zoom === next.zoom &&
    previous.labelZoomThreshold === next.labelZoomThreshold &&
    (previous.subdued ?? false) === (next.subdued ?? false) &&
    previous.outlineFront === next.outlineFront &&
    previous.combatProjectionLookup === next.combatProjectionLookup &&
    mapBoundsEqual(previous.mapHexes, next.mapHexes) &&
    arcListEqual(previous.visibleArcs, next.visibleArcs)
  );
}

function ArcShape({
  arc,
  center,
  testId,
}: {
  readonly arc: Exclude<UiFiringArc, 'out-of-arc'>;
  readonly center: IOverlayPoint;
  readonly testId: string;
}): React.ReactElement {
  const { x, y } = center;

  if (arc === 'front') {
    return (
      <path
        d={`M ${x - 8} ${y + 4} L ${x} ${y - 6} L ${x + 8} ${y + 4}`}
        fill="none"
        stroke={MAP_ARC_PAINT.front.mark}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        data-testid={testId}
      />
    );
  }

  if (arc === 'rear') {
    return (
      <line
        x1={x - 8}
        y1={y}
        x2={x + 8}
        y2={y}
        stroke={MAP_ARC_PAINT.rear.mark}
        strokeWidth={2.5}
        strokeLinecap="round"
        data-testid={testId}
      />
    );
  }

  return (
    <circle
      cx={x}
      cy={y}
      r={3.5}
      fill={MAP_ARC_PAINT.side.mark}
      fillOpacity={0.9}
      data-testid={testId}
    />
  );
}

function ArcTextBadge({
  hex,
  center,
  style,
  projection,
}: {
  readonly hex: IHexCoordinate;
  readonly center: IOverlayPoint;
  readonly style: ArcStyle;
  readonly projection: ITabletopOverlayProjection | null;
}): React.ReactElement {
  const width = style.shortLabel.length * 6 + 10;
  const key = coordToKey(hex);

  // No label of its own: the enclosing hex image's name starts with the
  // unabbreviated arc label, and an image's contents are presentational.
  return (
    <g
      data-testid={`firing-arc-label-${key}`}
      data-arc-label={style.shortLabel}
    >
      <OverlayUpright projection={projection} anchor={center}>
        {({ x, y }) => (
          <>
            <rect
              x={x - width / 2}
              y={y + 10}
              width={width}
              height={13}
              rx={3}
              fill="#0f172a"
              fillOpacity={0.86}
              stroke={MAP_ARC_PAINT[style.paint].edge}
              strokeWidth={1}
            />
            <text
              x={x}
              y={y + 19}
              textAnchor="middle"
              fontSize={ARC_BADGE_FONT_SIZE}
              fontWeight="bold"
              fill="#f8fafc"
            >
              {style.shortLabel}
            </text>
          </>
        )}
      </OverlayUpright>
    </g>
  );
}

function FiringArcOverlayComponent({
  unit,
  hexes,
  maxRange,
  mapHexes,
  enabled = true,
  visibleArcs,
  combatProjectionLookup,
  zoom = 1,
  labelZoomThreshold = DEFAULT_LABEL_ZOOM_THRESHOLD,
  testId = 'firing-arc-overlay',
  subdued = false,
  outlineFront = false,
}: FiringArcOverlayProps): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const strengths = useMapFillStrengths();
  const arcHexes = useMemo(() => {
    if (!enabled || !unit) return [];

    return classifyFiringArcHexes(unit, hexes, {
      mapHexes,
      maxRange,
      includeOrigin: false,
      visibleArcs,
    }).filter((classification) => classification.arc !== 'out-of-arc');
  }, [enabled, hexes, mapHexes, maxRange, unit, visibleArcs]);
  const frontEdge = useMemo(() => {
    if (!outlineFront) return '';
    const front = arcHexes
      .filter(({ arc }) => arc === 'front')
      .map(({ hex }) => hex);
    const outside = new Set(hexes.map(coordToKey));
    if (unit) outside.delete(coordToKey(unit.coord));
    for (const cell of front) outside.delete(coordToKey(cell));
    return areaBoundary(front, outside, projection);
  }, [arcHexes, hexes, outlineFront, projection, unit]);
  const representativeKeys = useMemo(
    () => buildRepresentativeArcKeySet(arcHexes),
    [arcHexes],
  );
  // Default mode badges the representative hexes above the text zoom; subdued
  // mode draws only those hexes' shapes, at every zoom, and never badges.
  // A fitted phone and a large display may share the same zoom value.
  // Keep the directional shapes when the actual type would be unreadable.
  const scale = useTabletopScale();
  const showBadges =
    !subdued &&
    zoom >= labelZoomThreshold &&
    (!projection || scale * ARC_BADGE_FONT_SIZE >= MIN_TABLETOP_BADGE_PX);
  const renderedArcHexes = useMemo(
    () =>
      subdued
        ? arcHexes.filter(({ hex }) => representativeKeys.has(coordToKey(hex)))
        : arcHexes,
    [arcHexes, representativeKeys, subdued],
  );

  // Movement costs sit upright at the centre. Offset the symbol into the
  // right-hand margin of the same tile in every camera view. Only the
  // anchor shifts, so the shape still turns with the board.
  const markerOffset =
    subdued && projection
      ? rotateMapPoint({ x: 25, y: 0 }, -projection.rotationStep)
      : null;

  return (
    <g
      pointerEvents="none"
      data-testid={testId}
      role="group"
      aria-label="Firing arc overlay"
      data-origin={unit ? coordToKey(unit.coord) : undefined}
      data-facing={unit?.facing}
      data-arc-presentation={subdued ? 'subdued' : undefined}
    >
      {frontEdge && (
        <g
          fill="none"
          strokeLinecap="round"
          data-testid="front-arc-edge"
          data-map-key="arc-front-edge"
        >
          <path
            d={frontEdge}
            stroke={MAP_FRONT_EDGE.under}
            strokeWidth={3.5}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={frontEdge}
            stroke={MAP_FRONT_EDGE.over}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
      {renderedArcHexes.map(({ hex, arc }) => {
        const typedArc = arc as Exclude<UiFiringArc, 'out-of-arc'>;
        const style = ARC_STYLES[typedArc];
        const key = coordToKey(hex);
        const combatProjection = combatProjectionLookup?.get(key);
        const combatSummary =
          firingArcCombatProjectionSummary(combatProjection);
        const projectionAttributes =
          firingArcCombatProjectionAttributes(combatProjection);
        const title = combatSummary
          ? `${style.label} at (${hex.q}, ${hex.r}); ${combatSummary}`
          : `${style.label} at (${hex.q}, ${hex.r})`;
        // Fills are true hex polygons, so the lifted centre only translates.
        const center = overlayHexCenter(projection, hex);

        return (
          <g
            key={key}
            data-testid={`firing-arc-hex-${key}`}
            data-arc={typedArc}
            role="img"
            aria-label={title}
            {...projectionAttributes}
          >
            <title>{title}</title>
            {!subdued && (
              <path
                d={hexPath(center.x, center.y)}
                fill={MAP_ARC_PAINT[style.paint].fill}
                fillOpacity={
                  style.paint === 'side' ? strengths.arcSide : strengths.arcEnd
                }
                stroke={MAP_ARC_PAINT[style.paint].edge}
                strokeWidth={1.5}
                data-map-key={`arc-${style.paint}`}
                data-testid={`firing-arc-fill-${key}`}
                {...projectionAttributes}
              />
            )}
            <g data-map-key={subdued ? `arc-${style.paint}-mark` : undefined}>
              <ArcShape
                arc={typedArc}
                center={
                  markerOffset
                    ? {
                        x: center.x + markerOffset.x,
                        y: center.y + markerOffset.y,
                      }
                    : center
                }
                testId={`firing-arc-shape-${typedArc}-${key}`}
              />
            </g>
            {showBadges && representativeKeys.has(key) && (
              <ArcTextBadge
                hex={hex}
                center={center}
                style={style}
                projection={projection}
              />
            )}
          </g>
        );
      })}
    </g>
  );
}

export const FiringArcOverlay = React.memo(
  FiringArcOverlayComponent,
  areFiringArcOverlayPropsEqual,
);

export default FiringArcOverlay;
