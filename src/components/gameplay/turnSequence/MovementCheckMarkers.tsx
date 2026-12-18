// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
// @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
import React from 'react';

import type { IBudgetOption, IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import {
  TabletopWaypointContext,
  useTabletopProjection,
  useTabletopScale,
  useTabletopVisibleRect,
} from '../HexMapDisplay/TabletopContext';
import {
  formatCheckWarning,
  type IBudgetCheckForecast,
} from '../MovementIntentComposer/movementConsequences';
import {
  showTipBadge,
  waypointBadge,
  type IWaypointPath,
} from '../overlays/waypointBadge';
import { cameraWorldSize, type IScreenSizeBounds } from './movementTraceModel';

/** Marker ink: amber triangle on a dark edge reads on ice, pavement and woods. */
const MARKER_FILL = '#fbbf24';
const MARKER_INK = '#102034';
const MARKER_SIZE = 9;
const MARKER_BOUNDS: IScreenSizeBounds = {
  min: 11,
  max: 16,
  maxWorld: HEX_SIZE * 0.45,
};
/** Upper-right of the hex in screen space, clear of the miniature's base. */
const CORNER = { x: HEX_SIZE * 0.5, y: -HEX_SIZE * 0.5 };

const fmt = (n: number) => Math.round(n * 1000) / 1000;

export interface IMovementCheckMarker {
  readonly key: string;
  readonly hex: IHexCoordinate;
  readonly warnings: readonly string[];
}

const knownHex = (hex: IHexCoordinate | undefined): hex is IHexCoordinate =>
  !!hex && Number.isFinite(hex.q) && Number.isFinite(hex.r);

/**
 * One marker per route hex carrying forecast checks for the selected
 * budget, in route order. Checks with no known location, or at hexes no
 * longer on the drafted route (a stale forecast), are left to the composer's
 * text list. Warning text is the composer's own line, so both stay in step.
 */
export function movementCheckMarkers(
  budget: IBudgetOption | undefined,
  route: readonly IHexCoordinate[],
): readonly IMovementCheckMarker[] {
  if (!budget?.checks?.length || !route.length) return [];
  const onRoute = new Set(route.map(coordToKey));
  const byKey = new Map<
    string,
    { hex: IHexCoordinate; checks: IBudgetCheckForecast[] }
  >();
  for (const check of budget.checks) {
    if (!knownHex(check.hex)) continue;
    const key = coordToKey(check.hex);
    if (!onRoute.has(key)) continue;
    const group = byKey.get(key);
    if (group) group.checks.push(check);
    else byKey.set(key, { hex: check.hex, checks: [check] });
  }
  return Array.from(byKey, ([key, { hex, checks }]) => ({
    key,
    hex,
    warnings: [...checks]
      .sort((a, b) => a.step - b.step)
      .map((check) => formatCheckWarning(budget, check)),
  }));
}

/**
 * Small amber warning triangles at the hexes where the selected movement
 * mode forecasts a piloting roll. Non-interactive: each marker is an image
 * whose accessible name is the full warning. Keep endpoint warnings beside
 * the pop marker and on the side opposite the total badge.
 */
export function MovementCheckMarkers({
  budget,
  route,
  waypoints,
}: {
  readonly waypoints?: IWaypointPath;
  readonly budget: IBudgetOption | undefined;
  /** The drafted route from the unit's hex; empty when nothing is drafted. */
  readonly route: readonly IHexCoordinate[];
}): React.ReactElement | null {
  const projection = useTabletopProjection();
  const scale = useTabletopScale();
  const viewport = useTabletopVisibleRect();
  const tip = React.useContext(TabletopWaypointContext);
  const markers = movementCheckMarkers(budget, route);
  if (!markers.length) return null;
  const center = projection?.center ?? hexToPixel;
  const screen = projection?.screen ?? hexToPixel;
  const end = route.at(-1);
  const lastLeg = waypoints?.legs.at(-1);
  const from = lastLeg?.from.hex ?? route.at(-2);
  // At a viewport edge the total can switch sides. Follow the same placement
  // as the price rather than guessing its location from the approach.
  const badge =
    tip ??
    (lastLeg && waypoints && showTipBadge(waypoints)
      ? waypointBadge(
          lastLeg,
          waypoints.routeTotal,
          projection,
          scale,
          viewport,
        )
      : undefined);
  const priceOnRight = badge
    ? badge.offset.x > 0
    : end && from && screen(end).x > screen(from).x;
  const tipOffset =
    end && from
      ? { x: (priceOnRight ? -1 : 1) * HEX_SIZE * 0.55, y: 0 }
      : CORNER;
  const size = cameraWorldSize(MARKER_SIZE, scale, MARKER_BOUNDS);
  const half = size / 2;
  const triangle = `M0 ${fmt(-half)}L${fmt(half * 1.1)} ${fmt(half * 0.85)}L${fmt(-half * 1.1)} ${fmt(half * 0.85)}Z`;
  return (
    <g data-testid="movement-check-markers" pointerEvents="none">
      {markers.map((marker) => {
        const at = center(marker.hex);
        const offset =
          end && marker.key === coordToKey(end) ? tipOffset : CORNER;
        const label = marker.warnings.join('; ');
        const count = marker.warnings.length;
        return (
          <g
            key={marker.key}
            data-testid="movement-check-marker"
            data-hex={marker.key}
            data-check-count={count}
            role="img"
            aria-label={label}
            transform={`translate(${fmt(at.x)} ${fmt(at.y)})${projection ? ' ' + projection.upright : ''} translate(${fmt(offset.x)} ${fmt(offset.y)})`}
          >
            <title>{label}</title>
            <path
              d={triangle}
              fill={MARKER_FILL}
              stroke={MARKER_INK}
              strokeWidth={fmt(size * 0.12)}
              strokeLinejoin="round"
            />
            <text
              aria-hidden="true"
              y={fmt(half * 0.3)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fmt(size * 0.75)}
              fontWeight={800}
              fill={MARKER_INK}
            >
              {count > 1 ? count : '!'}
            </text>
          </g>
        );
      })}
    </g>
  );
}
