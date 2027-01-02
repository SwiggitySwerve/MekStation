/**
 * Shared anchoring for SVG overlays drawn inside `map-projection-layer`.
 *
 * In the tabletop camera every hex is lifted by its elevation, so overlay
 * endpoints, per-hex glyphs and labels must sit on the lifted cell centre
 * the tile itself is drawn at. The projection owner (`TabletopContext`)
 * supplies that centre; overlays never compute lift or camera maths here.
 * Outside tabletop mode the anchor is exactly `hexToPixel(hex)`. No wrapper
 * element is emitted there, unless a flat board lies turned.
 */

import React from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import type { ITabletopProjection } from './tabletopProjection';

import { hexToPixel } from './renderHelpers';
import {
  useFlatProjection,
  useTabletopProjection,
  useTabletopScale,
} from './TabletopContext';

export interface IOverlayPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The only projection members overlays read: lifted local centre, its
 * screen-aligned equivalent, camera step and upright transform.
 */
export type ITabletopOverlayProjection = Pick<
  ITabletopProjection,
  'center' | 'screen' | 'rotationStep' | 'upright'
> & { /** Seen from straight above. */ readonly flat?: true };

const LOCAL_ORIGIN: IOverlayPoint = { x: 0, y: 0 };

/** The tabletop projection, that of a flat board that lies turned, or `null`. */
export function useOverlayTabletopProjection(): ITabletopOverlayProjection | null {
  const flat = useFlatProjection();
  return useTabletopProjection() ?? flat;
}

/** Lifted cell centre in tabletop mode; the flat hex centre otherwise. */
export function overlayHexCenter(
  projection: ITabletopOverlayProjection | null,
  hex: IHexCoordinate,
): IOverlayPoint {
  return projection ? projection.center(hex) : hexToPixel(hex);
}

/** Midpoint of two overlay anchors (valid because the parent map is affine). */
export function overlayMidpoint(
  from: IOverlayPoint,
  to: IOverlayPoint,
): IOverlayPoint {
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

export interface OverlayUprightProps {
  readonly projection: ITabletopOverlayProjection | null;
  /** Local anchor point, usually from `overlayHexCenter`. */
  readonly anchor: IOverlayPoint;
  /** Draw content relative to the given origin. */
  readonly children: (origin: IOverlayPoint) => React.ReactNode;
}

/**
 * Keeps badge text and glyphs upright and unsquashed under the tabletop
 * camera and on a turned flat board. Legacy modes render the children at the anchor with no wrapper.
 */
export function OverlayUpright({
  projection,
  anchor,
  children,
}: OverlayUprightProps): React.ReactElement {
  if (!projection) return <>{children(anchor)}</>;
  return (
    <g
      transform={`translate(${anchor.x} ${anchor.y})`}
      data-tabletop-upright="true"
    >
      <g transform={projection.upright}>{children(LOCAL_ORIGIN)}</g>
    </g>
  );
}

/** Keep a readout in CSS pixels around its lifted anchor at every board zoom. */
export function ScreenSizedOverlay({
  projection,
  anchor,
  children,
}: OverlayUprightProps): React.ReactElement {
  const scale = useTabletopScale();
  const inverse = scale > 0 ? 1 / scale : 1;
  return (
    <OverlayUpright projection={projection} anchor={anchor}>
      {(origin) => (
        <g
          transform={`translate(${origin.x} ${origin.y}) scale(${inverse}) translate(${-origin.x} ${-origin.y})`}
        >
          {children(origin)}
        </g>
      )}
    </OverlayUpright>
  );
}
