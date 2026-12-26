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
 * The smallest screen offset (px) from the centred position that keeps every
 * framed point `edge` px inside the viewport and every framed or clear point
 * a hex clear of the measured controls, or null when none does.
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
  const offsets = steps(roomX)
    .flatMap((x) => steps(roomY).map((y) => ({ x, y })))
    .sort((a, b) => distance(a) - distance(b));
  if (
    preferred &&
    Math.abs(preferred.x) <= roomX &&
    Math.abs(preferred.y) <= roomY
  )
    offsets.unshift(preferred);
  const pad = Math.max(minimumClearance, controlClearance(scale));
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
