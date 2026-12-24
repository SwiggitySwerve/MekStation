/**
 * WaypointLayer
 *
 * Per `tactical-movement-intent-composer` (tactical-map-interface delta, ADDED
 * requirement "Waypoint Composition Interaction", task 3.4): renders the
 * composed Locomotion Path as anchored legs with:
 *
 *  - a distinct marker at every Waypoint,
 *  - a Pivot Point indicator (with its facing-change MP) wherever travel
 *    direction changes at a waypoint,
 *  - a per-leg cost chip labelled "Leg N MP" so it never reads as a total
 *    (gated below `medium` zoom per the design open-question resolution),
 *  - when the parent supplies the selected budget's canonical route total
 *    (`IBudgetOption.ledgerMp`, which already prices posture and the final
 *    facing turn), one upright total badge just past the route tip, on the
 *    side away from the mover. A single leg then drops its chip, which would
 *    only repeat the total. No selected budget means no total: the layer
 *    never prices the route itself.
 *
 * Markers, pivot indicators, and cost chips are NON-interactive except the pop
 * affordance on the LAST waypoint — clicking the last waypoint pops the final
 * leg (spec: "pop affordance is limited to the last waypoint"). The pop click is
 * routed through the same `onPopLastWaypoint` the map click handler uses, so the
 * pure-SVG layer stays presentational.
 *
 * The component is pure SVG and mounts inside the HexMapDisplay `<svg>` via the
 * foreground, inheriting the projection transform. In the
 * tabletop camera every anchor is the lifted cell centre and labels stay
 * upright.
 */

import React from 'react';

import type {
  IOverlayPoint,
  ITabletopOverlayProjection,
} from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import type {
  Facing,
  IHexCoordinate,
  ILocomotionLeg,
  MovementType,
} from '@/types/gameplay';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import { facingToAngle } from '@/utils/gameplay/hexMath';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import {
  TabletopWaypointContext,
  useTabletopScale,
  useTabletopVisibleRect,
} from '../HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from '../HexMapDisplay/tabletopProjection';
import { headingArrowPoints } from '../tabletop/TabletopLabels.headingTag';
import {
  waypointBadge,
  waypointRouteDescription,
  showTipBadge,
  legPriceChip,
  pivotPrice,
  showLegPrices,
  routePriceShifts,
  LAST_WAYPOINT_RADIUS,
  type IWaypointPath,
  type IWaypointRouteTotal,
} from './waypointBadge';

export interface WaypointLayerProps extends IWaypointPath {
  /** Pop the final leg (fired when the last waypoint marker is clicked). */
  readonly onPopLastWaypoint?: () => void;
  /** MovementTraces already draws the accepted per-hex path on the live board. */
  readonly showConnections?: boolean;
  /** Optional testid passthrough. */
  readonly testId?: string;
}

/** The badge and destination share the same camera-relative heading. */
function RouteHeading({
  facing,
  projection,
  x,
  y,
  size,
}: {
  readonly facing: Facing;
  readonly projection: ITabletopOverlayProjection | null;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}): React.ReactElement {
  const heading = projection
    ? tabletopHeadingDegrees(facing, projection.rotationStep)
    : facingToAngle(facing);
  return (
    <polygon
      data-route-facing={facing}
      points={headingArrowPoints(size)}
      transform={`translate(${x} ${y}) rotate(${heading})`}
      fill="var(--tactical-primary, #fbbf24)"
      pointerEvents="none"
    />
  );
}

function routeAttributes(total: IWaypointRouteTotal) {
  return {
    'data-testid': 'waypoint-route-total',
    'data-route-total-mode': total.mode,
    'data-route-total-mp': total.mp,
    'aria-label': waypointRouteDescription(total),
  };
}

/** Local routes may pop their last leg. A solo or hosted preview is passive. */
export function WaypointMarker({
  hex,
  isLast,
  facing,
  summaryTotal,
  onPopLastWaypoint,
}: {
  readonly summaryTotal?: IWaypointRouteTotal;
  readonly hex: IHexCoordinate;
  readonly isLast: boolean;
  readonly facing?: Facing;
  readonly onPopLastWaypoint?: () => void;
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const { x, y } = overlayHexCenter(projection, hex);
  const pop = isLast ? onPopLastWaypoint : undefined;
  const heading = isLast ? facing : undefined;
  const action = pop ? `Remove last waypoint at ${hex.q}, ${hex.r}` : undefined;
  const direction =
    heading !== undefined ? `Facing ${getFacingName(heading)}` : undefined;
  return (
    <g
      data-testid={`waypoint-marker-${hex.q}-${hex.r}`}
      data-waypoint-last={isLast ? 'true' : undefined}
      data-waypoint-interactive={pop ? 'true' : undefined}
      pointerEvents={pop ? undefined : 'none'}
      className={
        pop
          ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : undefined
      }
      role={pop ? 'button' : direction ? 'img' : undefined}
      tabIndex={pop ? 0 : undefined}
      aria-label={action ?? direction}
      aria-description={pop ? direction : undefined}
      onClick={pop}
      onKeyDown={
        pop
          ? (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              if (event.repeat) return;
              event.currentTarget.ownerSVGElement?.focus({
                preventScroll: true,
              });
              pop();
            }
          : undefined
      }
    >
      {pop && <title>{direction ? `${direction}. ${action}` : action}</title>}
      <circle
        cx={x}
        cy={y}
        r={isLast ? LAST_WAYPOINT_RADIUS : 8}
        fill={
          heading !== undefined ? '#0f172a' : isLast ? '#2563eb' : '#1e293b'
        }
        stroke="#f8fafc"
        strokeWidth={2}
        fillOpacity={0.95}
      />
      {isLast && (
        <OverlayUpright projection={projection} anchor={{ x, y }}>
          {(origin) =>
            heading !== undefined ? (
              <g {...(summaryTotal && routeAttributes(summaryTotal))}>
                <RouteHeading
                  facing={heading}
                  projection={projection}
                  {...origin}
                  size={18}
                />
              </g>
            ) : (
              <text
                x={origin.x}
                y={origin.y + 4}
                textAnchor="middle"
                fontSize={12}
                fontWeight={700}
                fill="#f8fafc"
                pointerEvents="none"
              >
                {'×'}
              </text>
            )
          }
        </OverlayUpright>
      )}
    </g>
  );
}

function legAttributes({ q, r }: IHexCoordinate, mp: number) {
  return {
    'data-testid': `leg-cost-chip-${q}-${r}`,
    'data-leg-mp': mp,
    'aria-label': `Leg cost ${mp} MP`,
  };
}

function WaypointPrice({
  leg,
  mode,
  projection,
  pivot = false,
  shift,
}: {
  readonly shift: IOverlayPoint;
  readonly leg: ILocomotionLeg;
  readonly mode?: MovementType;
  readonly projection: ITabletopOverlayProjection | null;
  readonly pivot?: boolean;
}): React.ReactElement | null {
  const price = pivot
    ? pivotPrice(leg, mode)
    : legPriceChip(leg, projection?.center ?? hexToPixel, mode);
  if (!price) return null;
  const { hex, facingChange } = leg.to;
  const { rect, label } = price;
  const isLeg = 'mp' in price;
  const anchor = isLeg ? price.anchor : overlayHexCenter(projection, hex);
  const attributes = isLeg
    ? legAttributes(hex, price.mp)
    : {
        'data-testid': `pivot-indicator-${hex.q}-${hex.r}`,
        'data-pivot-facing-change': facingChange,
      };
  return (
    <g {...attributes} pointerEvents="none">
      <OverlayUpright projection={projection} anchor={anchor}>
        {(origin) => {
          const x = origin.x + shift.x;
          const y = origin.y + shift.y;
          return (
            <>
              <rect
                x={x + rect.x}
                y={y + rect.y}
                width={rect.width}
                height={rect.height}
                rx={isLeg ? 9 : 4}
                fill="#0f172a"
                fillOpacity={isLeg ? 0.85 : 0.9}
              />
              <text
                x={x}
                y={y + (isLeg ? 3 : price.baseline)}
                textAnchor="middle"
                fontSize={isLeg ? 11 : price.fontSize}
                fontWeight={600}
                fill="#f8fafc"
              >
                {label}
              </text>
            </>
          );
        }}
      </OverlayUpright>
    </g>
  );
}

function TipBadge({
  leg,
  total,
  projection,
}: {
  readonly leg: ILocomotionLeg;
  readonly total?: IWaypointRouteTotal;
  readonly projection: ITabletopOverlayProjection | null;
}): React.ReactElement {
  const scale = useTabletopScale();
  const viewport = useTabletopVisibleRect();
  const { label, offset, width, height, font, headingWidth } =
    React.useContext(TabletopWaypointContext) ??
    waypointBadge(leg, total, projection, scale, viewport);
  const facing = total?.facing;
  const accent = total ? 'var(--tactical-primary, #fbbf24)' : '#f8fafc';
  const anchor = overlayHexCenter(projection, leg.to.hex);
  return (
    <OverlayUpright projection={projection} anchor={anchor}>
      {(origin) => (
        // Measure the leader, price and heading together in upright space.
        // Rotating their world-space bounding box a second time can clip it.
        <g
          {...(total
            ? routeAttributes(total)
            : legAttributes(leg.to.hex, leg.mpCost))}
          pointerEvents="none"
        >
          {/* The price can move away from its endpoint to clear a cost
                chip. Join them underneath the badge and the pop marker. */}
          <line
            x1={origin.x}
            y1={origin.y}
            x2={origin.x + offset.x}
            y2={origin.y + offset.y}
            stroke="#f8fafc"
            strokeWidth={font / 3}
          />
          <line
            x1={origin.x}
            y1={origin.y}
            x2={origin.x + offset.x}
            y2={origin.y + offset.y}
            stroke="#0f172a"
            strokeWidth={font / 6}
          />
          <rect
            x={origin.x + offset.x - width / 2}
            y={origin.y + offset.y - height / 2}
            width={width}
            height={height}
            rx={font / 3}
            fill="#0f172a"
            stroke={accent}
            strokeWidth={font / 12}
          />
          {facing !== undefined && (
            <RouteHeading
              facing={facing}
              projection={projection}
              size={headingWidth}
              x={origin.x + offset.x - width / 2 + font}
              y={origin.y + offset.y}
            />
          )}
          <text
            x={origin.x + offset.x + headingWidth / 2}
            y={origin.y + offset.y + font / 3}
            textAnchor="middle"
            fontSize={font}
            fontWeight={700}
            fill="#f8fafc"
          >
            {label}
          </text>
        </g>
      )}
    </OverlayUpright>
  );
}

export function WaypointLayer({
  legs,
  zoom,
  onPopLastWaypoint,
  routeTotal,
  totalInSummary,
  showConnections = true,
  testId = 'waypoint-layer',
}: WaypointLayerProps): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  if (legs.length === 0) return null;
  const showCostChips = showLegPrices({ legs, zoom });
  const lastIndex = legs.length - 1;
  const showBadge = showTipBadge({ legs, zoom, routeTotal, totalInSummary });
  const shifts = routePriceShifts(
    { legs, zoom, routeTotal },
    projection?.screen ?? hexToPixel,
  );

  return (
    <g data-testid={testId} data-waypoint-count={legs.length}>
      {/* Anchored leg polylines (composed path spine). */}
      {showConnections &&
        legs.map((leg, index) => {
          const from = overlayHexCenter(projection, leg.from.hex);
          const to = overlayHexCenter(projection, leg.to.hex);
          return (
            <line
              key={`waypoint-leg-${index}`}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke="#2563eb"
              strokeWidth={3}
              strokeOpacity={0.7}
              strokeLinecap="round"
              pointerEvents="none"
            />
          );
        })}
      {showBadge && (
        <TipBadge
          leg={legs[lastIndex]}
          total={routeTotal}
          projection={projection}
        />
      )}
      {showCostChips &&
        legs.map((leg, index) => (
          <WaypointPrice
            key={`leg-chip-${index}`}
            shift={shifts[index].chip}
            mode={routeTotal?.mode}
            leg={leg}
            projection={projection}
          />
        ))}
      {legs.map((leg, index) => (
        <WaypointPrice
          pivot
          key={`leg-pivot-${index}`}
          shift={shifts[index].pivot}
          mode={routeTotal?.mode}
          leg={leg}
          projection={projection}
        />
      ))}
      {legs.map((leg, index) => (
        <WaypointMarker
          key={`leg-marker-${index}`}
          hex={leg.to.hex}
          isLast={index === lastIndex}
          facing={routeTotal?.facing}
          summaryTotal={showBadge ? undefined : routeTotal}
          onPopLastWaypoint={onPopLastWaypoint}
        />
      ))}
    </g>
  );
}
