import type {
  IHexCoordinate,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';

import {
  HEX_HEIGHT,
  HEX_SIZE,
  HEX_WIDTH,
  hexToPixel,
} from '@/constants/hexMap';

import { projectMapPoint } from './projection';

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CameraPoint {
  readonly x: number;
  readonly y: number;
}

export interface CameraLayerProjection {
  readonly projectionMode: MapProjectionMode;
  readonly isometricRotationStep: MapIsometricRotationStep;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function buildMapViewBox(radius: number): ViewBox {
  const padding = HEX_SIZE * 2;
  const minX = -radius * HEX_WIDTH * 0.75 - padding;
  const maxX = radius * HEX_WIDTH * 0.75 + padding;
  const minY = -radius * HEX_HEIGHT - padding;
  const maxY = radius * HEX_HEIGHT + padding;
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function clampPanToViewBox(
  next: CameraPoint,
  currentZoom: number,
  viewBox: ViewBox,
): CameraPoint {
  const halfWidth = (viewBox.width * currentZoom) / 2;
  const halfHeight = (viewBox.height * currentZoom) / 2;
  return {
    x: clamp(next.x, -halfWidth, halfWidth),
    y: clamp(next.y, -halfHeight, halfHeight),
  };
}

export interface CameraState {
  readonly pan: CameraPoint;
  readonly viewBox: ViewBox;
  readonly zoom: number;
}

export function cameraViewBox({ pan, viewBox, zoom }: CameraState): ViewBox {
  const scale = 1 / zoom;
  const width = viewBox.width * scale;
  const height = viewBox.height * scale;
  const x = viewBox.x - pan.x * scale + (viewBox.width - width) / 2;
  const y = viewBox.y - pan.y * scale + (viewBox.height - height) / 2;
  return { x, y, width, height };
}

export function transformedViewBoxForCamera(camera: CameraState): string {
  return formatViewBox(cameraViewBox(camera));
}

/** Screen-space similarity `p -> scale * p + (x, y)` about the svg's top-left. */
export interface ScreenTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export const IDENTITY_SCREEN_TRANSFORM: ScreenTransform = {
  x: 0,
  y: 0,
  scale: 1,
};

export function formatViewBox({ x, y, width, height }: ViewBox): string {
  return `${x} ${y} ${width} ${height}`;
}

/**
 * The viewBox for an svg box `margin` px larger than the viewport on
 * every side that draws the viewport exactly as `viewBox` does in a
 * viewport-sized svg (default xMidYMid meet, letterbox included), plus
 * `margin` px more board around it.
 */
export function overscanViewBox(
  viewBox: ViewBox,
  size: { readonly width: number; readonly height: number },
  margin: number,
): ViewBox {
  const k = Math.min(size.width / viewBox.width, size.height / viewBox.height);
  const visibleWidth = size.width / k;
  const visibleHeight = size.height / k;
  const pad = margin / k;
  return {
    x: viewBox.x - (visibleWidth - viewBox.width) / 2 - pad,
    y: viewBox.y - (visibleHeight - viewBox.height) / 2 - pad,
    width: visibleWidth + 2 * pad,
    height: visibleHeight + 2 * pad,
  };
}

/**
 * Whether an svg overscanned by `margin` px, moved by `t`, still covers
 * the whole viewport (no blank edge shows).
 */
export function overscanCoversViewport(
  t: ScreenTransform,
  size: { readonly width: number; readonly height: number },
  margin: number,
): boolean {
  return (
    t.x - t.scale * margin <= 0 &&
    t.y - t.scale * margin <= 0 &&
    t.x + t.scale * (size.width + margin) >= size.width &&
    t.y + t.scale * (size.height + margin) >= size.height
  );
}

/**
 * The screen transform that makes an svg drawn with viewBox `from` look
 * like the same svg drawn with viewBox `to`, for an svg box of `size`
 * pixels with the default `preserveAspectRatio` (xMidYMid meet). Null
 * when the box or a viewBox is empty (nothing laid out yet).
 */
export function screenTransformBetweenViewBoxes(
  from: ViewBox,
  to: ViewBox,
  size: { readonly width: number; readonly height: number },
): ScreenTransform | null {
  const fit = (v: ViewBox): number =>
    Math.min(size.width / v.width, size.height / v.height);
  const k0 = fit(from);
  const k1 = fit(to);
  if (!(k0 > 0) || !(k1 > 0) || !Number.isFinite(k0 + k1)) return null;
  const scale = k1 / k0;
  const offset = (v: ViewBox, k: number) => ({
    x: (size.width - v.width * k) / 2,
    y: (size.height - v.height * k) / 2,
  });
  const o0 = offset(from, k0);
  const o1 = offset(to, k1);
  return {
    x: o1.x - o0.x * scale + (from.x - to.x) * k1,
    y: o1.y - o0.y * scale + (from.y - to.y) * k1,
    scale,
  };
}

export function cursorAnchoredPan({
  clampedZoom,
  cursorPoint,
  currentPan,
  currentZoom,
  svgBounds,
  viewBox,
}: {
  readonly clampedZoom: number;
  readonly cursorPoint: CameraPoint;
  readonly currentPan: CameraPoint;
  readonly currentZoom: number;
  readonly svgBounds: { readonly width: number; readonly height: number };
  readonly viewBox: ViewBox;
}): CameraPoint {
  // The cursor's fraction across the drawn viewBox. With the default
  // preserveAspectRatio (xMidYMid meet) the viewBox is letterboxed on one
  // axis, so that fraction is not the cursor's fraction of the svg box.
  const fit = Math.min(
    svgBounds.width / viewBox.width,
    svgBounds.height / viewBox.height,
  );
  const cfx =
    0.5 + (cursorPoint.x - svgBounds.width / 2) / (viewBox.width * fit);
  const cfy =
    0.5 + (cursorPoint.y - svgBounds.height / 2) / (viewBox.height * fit);
  const ratio = clampedZoom / currentZoom;
  const nextX =
    ratio * currentPan.x + viewBox.width * (ratio - 1) * (0.5 - cfx);
  const nextY =
    ratio * currentPan.y + viewBox.height * (ratio - 1) * (0.5 - cfy);
  return clampPanToViewBox({ x: nextX, y: nextY }, clampedZoom, viewBox);
}

export function panForCenteredHex({
  hex,
  layers,
  targetZoom,
  viewBox,
}: {
  readonly hex: IHexCoordinate;
  readonly layers: CameraLayerProjection;
  readonly targetZoom: number;
  readonly viewBox: ViewBox;
}): CameraPoint {
  const world = projectMapPoint(
    hexToPixel(hex.q, hex.r),
    layers.projectionMode,
    layers.isometricRotationStep,
  );
  return clampPanToViewBox(
    { x: -world.x * targetZoom, y: -world.y * targetZoom },
    targetZoom,
    viewBox,
  );
}
