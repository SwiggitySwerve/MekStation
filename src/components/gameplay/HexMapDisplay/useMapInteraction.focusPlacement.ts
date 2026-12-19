/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';

import type { CameraPoint } from './useMapInteraction.camera';
import type { ViewportFrame } from './useMapInteraction.fitInsets';

/** How the focus fit treats a hex. Frame hexes set the framed area. Clear
 * hexes (a mover's adjacent teammates) only have to stay out from under the
 * measured corner controls. */
export enum CameraFitRole {
  Frame = 'frame',
  Clear = 'clear',
}

export interface ICameraFitHex extends IHexCoordinate {
  readonly fitRole?: CameraFitRole;
}

export function isClearOnlyFitHex(hex: IHexCoordinate): boolean {
  return (hex as ICameraFitHex).fitRole === CameraFitRole.Clear;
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
  const pad = Math.max(minimumClearance, HEX_SIZE * scale + 3);
  const clear = (offset: CameraPoint) => (point: CameraPoint) => {
    const x = viewport.width / 2 + (point.x - centerX) * scale + offset.x;
    const y = viewport.height / 2 + (point.y - centerY) * scale + offset.y;
    return insets.every(
      (r) =>
        r.width <= 0 ||
        r.height <= 0 ||
        x + pad < r.x ||
        x - pad > r.x + r.width ||
        y + pad < r.y ||
        y - pad > r.y + r.height,
    );
  };
  return (
    offsets.find(
      (offset) =>
        points.every(clear(offset)) && clearPoints.every(clear(offset)),
    ) ?? null
  );
}
