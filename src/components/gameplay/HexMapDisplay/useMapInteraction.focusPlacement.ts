import type {
  IHexCoordinate,
  MapProjectionMode,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_SIZE, hexToPixel } from '@/constants/hexMap';

import type { ITabletopProjection } from './tabletopProjection';
import type { CameraPoint } from './useMapInteraction.camera';
import type { ViewportFrame } from './useMapInteraction.fitInsets';

import { projectMapPoint } from './projection';
import { ZOOM_MAX, ZOOM_MIN } from './useMapInteraction.constants';

/** How the focus fit treats a hex. Frame hexes set the framed area. Clear
 * hexes (a mover's adjacent teammates) only have to stay out from under the
 * measured corner controls. */
export enum CameraFitRole {
  Frame = 'frame',
  /** Extend an overview only when a reachable tile would be clipped. */
  Destination = 'destination',
  Clear = 'clear',
}

export interface ICameraFitHex extends IHexCoordinate {
  readonly fitRole?: CameraFitRole;
}

export function isClearOnlyFitHex(hex: IHexCoordinate): boolean {
  return (hex as ICameraFitHex).fitRole === CameraFitRole.Clear;
}

export interface CameraLayerProjection {
  readonly projectionMode: MapProjectionMode;
  readonly isometricRotationStep: MapIsometricRotationStep;
  readonly tabletop?: ITabletopProjection | null;
}

/** The fit can request a new heading before React commits its new layer,
 * particularly on reset. Lift is independent of that heading. */
export function cameraHexCenter(
  hex: IHexCoordinate,
  layers: CameraLayerProjection,
): CameraPoint {
  const p = projectMapPoint(
    hexToPixel(hex.q, hex.r),
    layers.projectionMode,
    layers.isometricRotationStep,
  );
  return layers.tabletop ? { x: p.x, y: p.y - layers.tabletop.lift(hex) } : p;
}

export function isDestination(hex: ICameraFitHex): boolean {
  return hex.fitRole === CameraFitRole.Destination;
}

const controlClearance = (scale: number) => HEX_SIZE * scale + 3;

function clearsControls(
  x: number,
  y: number,
  pad: number,
  insets: readonly ViewportFrame[],
): boolean {
  return insets.every(
    (r) =>
      r.width <= 0 ||
      r.height <= 0 ||
      x + pad < r.x ||
      x - pad > r.x + r.width ||
      y + pad < r.y ||
      y - pad > r.y + r.height,
  );
}

export function clipsDestination(
  destinations: readonly IHexCoordinate[],
  layers: CameraLayerProjection,
  visible: ViewportFrame,
  {
    viewport,
    insets = [],
  }: {
    readonly viewport: { readonly width: number };
    readonly insets?: readonly ViewportFrame[];
  },
): boolean {
  const scale = viewport.width / visible.width;
  return destinations.some((hex) => {
    const { x, y } = cameraHexCenter(hex, layers);
    return (
      x < visible.x + HEX_SIZE ||
      x > visible.x + visible.width - HEX_SIZE ||
      y < visible.y + HEX_SIZE ||
      y > visible.y + visible.height - HEX_SIZE ||
      !clearsControls(
        (x - visible.x) * scale,
        (y - visible.y) * scale,
        controlClearance(scale),
        insets,
      )
    );
  });
}

/** Steps per side when sliding a focused view within its spare room. */
const FOCUS_SLIDE_STEPS = 4;

/**
 * A screen offset (px) from the centred position that keeps every framed point
 * `edge` px inside the viewport and every framed or clear point a hex clear of
 * the measured controls: the `preferred` offset if it does, else the nearest to
 * it on a 9 by 9 grid over the spare room. Null when no sampled offset does.
 */
export function focusPlacement({
  points,
  clearPoints,
  insets,
  viewport,
  scale,
  edge,
  preferred,
  minimumClearance = 0,
  alignBelowControls = false,
}: {
  readonly points: readonly CameraPoint[];
  readonly clearPoints: readonly CameraPoint[];
  readonly insets: readonly ViewportFrame[];
  readonly viewport: { readonly width: number; readonly height: number };
  readonly scale: number;
  readonly edge: number;
  /** Keep an existing framing if its points already clear the controls. */
  readonly preferred?: CameraPoint;
  readonly minimumClearance?: number;
  /** Use narrow gaps between the turn list and movement controls. */
  readonly alignBelowControls?: boolean;
}): CameraPoint | null {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2,
    centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const roomX = Math.max(
    0,
    (viewport.width - (Math.max(...xs) - Math.min(...xs)) * scale) / 2 - edge,
  );
  const roomY = Math.max(
    0,
    (viewport.height - (Math.max(...ys) - Math.min(...ys)) * scale) / 2 - edge,
  );
  const steps = (room: number) =>
    Array.from(
      { length: 2 * FOCUS_SLIDE_STEPS + 1 },
      (_, i) => ((i - FOCUS_SLIDE_STEPS) / FOCUS_SLIDE_STEPS) * room,
    );
  const distance = (p: CameraPoint) =>
    Math.hypot(p.x - (preferred?.x ?? 0), p.y - (preferred?.y ?? 0));
  const pad = Math.max(minimumClearance, controlClearance(scale));
  const rows = steps(roomY);
  if (alignBelowControls) {
    // A full row of turns above and the orders below can leave less than
    // one grid step of vertical travel. Try the first clear row as well.
    const top = viewport.height / 2 + (Math.min(...ys) - centerY) * scale;
    for (const inset of insets) {
      const y = inset.y + inset.height + pad + 0.5 - top;
      if (Math.abs(y) <= roomY) rows.push(y);
    }
  }
  const offsets = steps(roomX)
    .flatMap((x) => rows.map((y) => ({ x, y })))
    .sort((a, b) => distance(a) - distance(b));
  if (
    preferred &&
    Math.abs(preferred.x) <= roomX &&
    Math.abs(preferred.y) <= roomY
  )
    offsets.unshift(preferred);
  const clear = (offset: CameraPoint) => (point: CameraPoint) => {
    const x = viewport.width / 2 + (point.x - centerX) * scale + offset.x;
    const y = viewport.height / 2 + (point.y - centerY) * scale + offset.y;
    return clearsControls(x, y, pad, insets);
  };
  return (
    offsets.find(
      (offset) =>
        points.every(clear(offset)) && clearPoints.every(clear(offset)),
    ) ?? null
  );
}

/**
 * The smallest screen offset (px) from the centred position that keeps every
 * point `edge` px inside the viewport and a hex clear of every control, within
 * the offsets the camera may pan to (`reach`), or null when there is none.
 * Each control rules out one rectangle of offsets per point, so the nearest
 * free offset lies on the centre lines, the reach or an edge of those
 * rectangles. Unlike the focus grid this finds even a narrow gap.
 */
function nearestClearOffset({
  points,
  insets,
  viewport,
  scale,
  edge,
  reach,
}: {
  readonly points: readonly CameraPoint[];
  readonly insets: readonly ViewportFrame[];
  readonly viewport: { readonly width: number; readonly height: number };
  readonly scale: number;
  readonly edge: number;
  readonly reach: ViewportFrame;
}): CameraPoint | null {
  const pad = controlClearance(scale);
  // Half a pixel past an edge, so that rounding cannot put it back inside.
  const slack = 0.5;
  const axis = (
    at: (p: CameraPoint) => number,
    size: number,
    reachStart: number,
    reachSize: number,
    span: (r: ViewportFrame) => readonly [number, number],
  ) => {
    const values = points.map(at);
    const low = Math.min(...values),
      high = Math.max(...values);
    const base = values.map((v) => size / 2 + (v - (low + high) / 2) * scale);
    const room = (size - (high - low) * scale) / 2 - edge;
    const from = Math.max(-room, reachStart),
      to = Math.min(room, reachStart + reachSize);
    const edges = insets.flatMap((r) => {
      const [start, end] = span(r);
      return base.flatMap((b) => [
        start - pad - slack - b,
        end + pad + slack - b,
      ]);
    });
    const offsets = [...new Set([0, from, to, ...edges])].filter(
      (v) => v >= from && v <= to,
    );
    return { base, offsets };
  };
  const x = axis(
    (p) => p.x,
    viewport.width,
    reach.x,
    reach.width,
    (r) => [r.x, r.x + r.width],
  );
  const y = axis(
    (p) => p.y,
    viewport.height,
    reach.y,
    reach.height,
    (r) => [r.y, r.y + r.height],
  );
  let best: CameraPoint | null = null;
  let nearest = Infinity;
  for (const dx of x.offsets) {
    for (const dy of y.offsets) {
      const distance = Math.hypot(dx, dy);
      if (
        distance < nearest &&
        points.every((_, i) =>
          clearsControls(x.base[i] + dx, y.base[i] + dy, pad, insets),
        )
      ) {
        best = { x: dx, y: dy };
        nearest = distance;
      }
    }
  }
  return best;
}

/** Zoom levels tried in each direction by nearestClearView. */
const VIEW_ZOOM_STEPS = 24;

/**
 * The view that keeps every point clear of the controls when the overview
 * cannot, or null when no step has room. It tries the overview's own scale,
 * then closer, since a closer view can put the points on different sides of a
 * control, and pulls back only if neither works. Room can come and go between
 * scales, so it tries each step instead of halving the range. The pan stays
 * within the camera's own limit.
 */
export function nearestClearView({
  points,
  insets,
  viewport,
  viewBox,
  k,
  maxZoom,
}: {
  readonly points: readonly CameraPoint[];
  readonly insets: readonly ViewportFrame[];
  readonly viewport: { readonly width: number; readonly height: number };
  readonly viewBox: ViewportFrame;
  /** Screen px per world unit at zoom 1. */
  readonly k: number;
  readonly maxZoom: number;
}): { readonly zoom: number; readonly pan: CameraPoint } | null {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const low = { x: Math.min(...xs), y: Math.min(...ys) },
    high = { x: Math.max(...xs), y: Math.max(...ys) };
  // The points' centre from the board's, in world units.
  const centre = {
    x: (low.x + high.x) / 2 - viewBox.x - viewBox.width / 2,
    y: (low.y + high.y) / 2 - viewBox.y - viewBox.height / 2,
  };
  const limit = Math.min(
    maxZoom,
    ZOOM_MAX,
    viewport.width / (k * (high.x - low.x + 2 * HEX_SIZE)),
    viewport.height / (k * (high.y - low.y + 2 * HEX_SIZE)),
  );
  for (const end of [limit, ZOOM_MIN]) {
    // The way out starts one step on: zoom 1 was the first one tried.
    for (let step = end === ZOOM_MIN ? 1 : 0; step <= VIEW_ZOOM_STEPS; step++) {
      const zoom = 1 + ((end - 1) * step) / VIEW_ZOOM_STEPS;
      if (zoom < ZOOM_MIN || zoom > limit) continue;
      const scale = k * zoom;
      const width = viewBox.width * scale,
        height = viewBox.height * scale;
      const offset = nearestClearOffset({
        points,
        insets,
        viewport,
        scale,
        edge: HEX_SIZE * scale,
        // The offsets the camera's pan limit allows, half the board each way.
        reach: {
          x: centre.x * scale - width / 2,
          y: centre.y * scale - height / 2,
          width,
          height,
        },
      });
      if (offset)
        return {
          zoom,
          pan: {
            x: offset.x / k - centre.x * zoom,
            y: offset.y / k - centre.y * zoom,
          },
        };
    }
  }
  return null;
}
