/**
 * Minimap geometry helpers.
 *
 * Extracted from the component so the math can be unit-tested in
 * isolation. Keeps the component file under 300 lines per project
 * guidance and means a failing "minimap click centers camera" test
 * can target the conversion, not the React render.
 *
 * @spec openspec/changes/add-minimap-and-camera-controls/specs/tactical-map-interface/spec.md
 */

import { HEX_HEIGHT, HEX_SIZE, HEX_WIDTH } from '@/constants/hexMap';

import { buildMapViewBox } from '../HexMapDisplay/useMapInteraction.camera';

/**
 * Longest side of the minimap frame in CSS pixels. The other side follows
 * the board's aspect (`minimapFrameSize`), so the frame carries no dead
 * letterbox padding.
 */
export const MINIMAP_SIZE = 184;
export const MINIMAP_MARGIN = 12;

/** World units of board-coloured breathing room around the outer hexes. */
export const MINIMAP_BOARD_MARGIN = HEX_SIZE * 0.4;

export interface IWorldBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

/** Minimap pixel extent: a number is a square, as older callers pass. */
export type MinimapSize =
  | number
  | { readonly width: number; readonly height: number };

function frameOf(size: MinimapSize): { width: number; height: number } {
  return typeof size === 'number' ? { width: size, height: size } : size;
}

/**
 * The camera's world bounds: the main map's viewBox (`buildMapViewBox`,
 * the one owner of that padding model), as min/max bounds.
 */
export function worldBoundsForRadius(radius: number): IWorldBounds {
  const box = buildMapViewBox(radius);
  return {
    minX: box.x,
    minY: box.y,
    maxX: box.x + box.width,
    maxY: box.y + box.height,
    width: box.width,
    height: box.height,
  };
}

/**
 * The locator's world bounds: the board's own extent (outer hex corners
 * of a flat-top board of `radius`) plus a thin margin, without the
 * camera's two-hex pan padding.
 */
export function minimapBoundsForRadius(radius: number): IWorldBounds {
  const halfWidth = radius * HEX_WIDTH * 0.75 + HEX_SIZE + MINIMAP_BOARD_MARGIN;
  const halfHeight =
    radius * HEX_HEIGHT + HEX_HEIGHT / 2 + MINIMAP_BOARD_MARGIN;
  return {
    minX: -halfWidth,
    minY: -halfHeight,
    maxX: halfWidth,
    maxY: halfHeight,
    width: halfWidth * 2,
    height: halfHeight * 2,
  };
}

/** The frame (CSS px) whose aspect matches `bounds`, longest side `maxSide`. */
export function minimapFrameSize(
  bounds: IWorldBounds,
  maxSide: number = MINIMAP_SIZE,
): { readonly width: number; readonly height: number } {
  if (bounds.width <= 0 || bounds.height <= 0) {
    return { width: maxSide, height: maxSide };
  }
  // Unrounded: a whole-pixel frame would scale x and y differently and
  // skew every dot and the viewport outline by a fraction of a percent.
  const scale = maxSide / Math.max(bounds.width, bounds.height);
  return { width: bounds.width * scale, height: bounds.height * scale };
}

/**
 * Largest share of the map area the minimap frame may cover on each axis.
 * At 320px wide the frame stays within 112px, clear of the board's left
 * half where unit labels sit; full size needs a map area at least ~526px
 * wide and ~368px tall.
 */
export const MINIMAP_HOST_FRACTION = { width: 0.35, height: 0.5 } as const;

/** Below this longest side the locator is unreadable and yields instead. */
export const MINIMAP_MIN_SIDE = 88;

/**
 * The longest frame side (for `minimapFrameSize`) that fits the map area:
 * `MINIMAP_SIZE` when the host has room or is unmeasured, smaller on narrow
 * or short hosts, and `null` when even `MINIMAP_MIN_SIDE` does not fit.
 */
export function minimapFitSide(
  bounds: IWorldBounds,
  host?: { readonly width: number; readonly height: number },
): number | null {
  if (!host || host.width <= 0 || host.height <= 0) return MINIMAP_SIZE;
  if (bounds.width <= 0 || bounds.height <= 0) return MINIMAP_SIZE;
  const longest = Math.max(bounds.width, bounds.height);
  const side = Math.min(
    MINIMAP_SIZE,
    ((host.width * MINIMAP_HOST_FRACTION.width) / bounds.width) * longest,
    ((host.height * MINIMAP_HOST_FRACTION.height) / bounds.height) * longest,
  );
  return side >= MINIMAP_MIN_SIDE ? side : null;
}

/**
 * Convert a click position on the minimap (in CSS pixels relative to
 * the minimap element) into a world-space coordinate. The inverse
 * operation to the SVG viewBox — pixel ratio is the minimap render
 * size over the world bounds.
 */
export function minimapPixelToWorld(
  pixel: { x: number; y: number },
  bounds: IWorldBounds,
  minimapSize: MinimapSize,
): { x: number; y: number } {
  const frame = frameOf(minimapSize);
  const worldX = bounds.minX + (pixel.x / frame.width) * bounds.width;
  const worldY = bounds.minY + (pixel.y / frame.height) * bounds.height;
  return { x: worldX, y: worldY };
}

/**
 * Convert world-space coordinates back to minimap pixel space. Used
 * by the viewport rectangle and the unit-dot placements.
 */
export function worldToMinimapPixel(
  world: { x: number; y: number },
  bounds: IWorldBounds,
  minimapSize: MinimapSize,
): { x: number; y: number } {
  const frame = frameOf(minimapSize);
  const px = ((world.x - bounds.minX) / bounds.width) * frame.width;
  const py = ((world.y - bounds.minY) / bounds.height) * frame.height;
  return { x: px, y: py };
}

/**
 * Given the main camera state, compute the viewport rectangle the
 * minimap should draw (in minimap pixel space). The rectangle
 * represents "what the user can currently see on the main map" and
 * updates live on every pan/zoom.
 *
 * Math:
 *   - Camera extent in world units = viewBox / zoom, centred on
 *     -pan / zoom (matches `transformedViewBox` in `useMapInteraction`).
 *   - The main svg letterboxes that extent into its viewport
 *     (`preserveAspectRatio` meet), so with a known `viewportAspect`
 *     (width / height) the visible extent grows along the longer axis.
 *   - Convert that center + extent to minimap pixels via the bounds.
 */
export function viewportRectOnMinimap(
  camera: {
    viewBox: Pick<IWorldBounds, 'width' | 'height'>;
    zoom: number;
    pan: { x: number; y: number };
    viewportAspect?: number;
  },
  bounds: IWorldBounds,
  minimapSize: MinimapSize,
): { x: number; y: number; width: number; height: number } {
  const scale = 1 / camera.zoom;
  let viewWorldW = camera.viewBox.width * scale;
  let viewWorldH = camera.viewBox.height * scale;
  const aspect = camera.viewportAspect;
  if (aspect && Number.isFinite(aspect) && aspect > 0 && viewWorldH > 0) {
    if (aspect > viewWorldW / viewWorldH) viewWorldW = viewWorldH * aspect;
    else viewWorldH = viewWorldW / aspect;
  }
  const centerWorldX = -camera.pan.x * scale;
  const centerWorldY = -camera.pan.y * scale;
  const topLeft = worldToMinimapPixel(
    { x: centerWorldX - viewWorldW / 2, y: centerWorldY - viewWorldH / 2 },
    bounds,
    minimapSize,
  );
  const bottomRight = worldToMinimapPixel(
    { x: centerWorldX + viewWorldW / 2, y: centerWorldY + viewWorldH / 2 },
    bounds,
    minimapSize,
  );
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: bottomRight.x - topLeft.x,
    height: bottomRight.y - topLeft.y,
  };
}

/** `rect` clipped to the frame, so the outline never draws off the locator. */
export function clipRectToFrame(
  rect: { x: number; y: number; width: number; height: number },
  minimapSize: MinimapSize,
): { x: number; y: number; width: number; height: number } {
  const frame = frameOf(minimapSize);
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  const right = Math.min(frame.width, rect.x + rect.width);
  const bottom = Math.min(frame.height, rect.y + rect.height);
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  };
}
