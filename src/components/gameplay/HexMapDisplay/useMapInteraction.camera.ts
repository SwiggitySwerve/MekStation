import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import {
  HEX_HEIGHT,
  HEX_SIZE,
  HEX_WIDTH,
  MECH_SPRITE_DIAMETER,
} from '@/constants/hexMap';
import { type IBoardSize, boardHexes } from '@/utils/gameplay/boardShape';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import {
  cameraPlace,
  homeHeading,
  standsOnPoint,
  TABLETOP_DEPTH,
} from './projection';
import {
  COMPACT_ZOOM_MAX,
  ZOOM_MAX,
  ZOOM_MIN,
} from './useMapInteraction.constants';
import {
  insetFitViewport,
  type ViewportFrame,
} from './useMapInteraction.fitInsets';
import {
  isDestination,
  cameraHexCenter,
  type CameraLayerProjection,
  clipsDestination,
  focusPlacement,
  isClearOnlyFitHex,
  nearestClearView,
  type ICameraFitHex,
} from './useMapInteraction.focusPlacement';

/** Kept free below the front hexes of the board, for the line at its edge. */
const EDGE_ROOM = 9;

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

export {
  cameraHexCenter,
  type CameraLayerProjection,
} from './useMapInteraction.focusPlacement';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * How far the centres of the outer hexes lie from the middle of the board,
 * across and down, on the ground turned by `step`. Both are the radius on a
 * hexagon.
 */
export function boardReach(
  size: IBoardSize,
  step: MapIsometricRotationStep = 0,
): CameraPoint {
  let columns = 0;
  let rows = 0;
  for (const hex of boardHexes(size)) {
    const { across, depth } = cameraPlace(hex, step);
    columns = Math.max(columns, Math.abs(across));
    rows = Math.max(rows, Math.abs(depth / 2));
  }
  return { x: columns * HEX_WIDTH * 0.75, y: rows * HEX_HEIGHT };
}

export function buildMapViewBox(
  size: IBoardSize,
  step: MapIsometricRotationStep = 0,
): ViewBox {
  const padding = HEX_SIZE * 2;
  const reach = boardReach(size, step);
  const minX = -reach.x - padding;
  const maxX = reach.x + padding;
  const minY = -reach.y - padding;
  const maxY = reach.y + padding;
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

const LONG_VIEW = buildMapViewBox(RECTANGLE_SIZES.long);
const LONG_FLAT_VIEW = buildMapViewBox(
  RECTANGLE_SIZES.long,
  homeHeading(RECTANGLE_SIZES.long),
);

/**
 * How many times further a board zooms in than others, for its box and that of
 * Long in the same view. Zoom 1 shows the whole board, so on one larger than
 * Long the same limit would leave a hex smaller.
 */
const furtherZoom = ({ width, height }: ViewBox, long: ViewBox): number =>
  Math.max(1, width / long.width, height / long.height);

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

/** Screen px per world unit of `viewBox` in a box of `size` px (xMidYMid meet). */
export function fitScale(
  viewBox: ViewBox,
  size: { readonly width: number; readonly height: number },
): number {
  return Math.min(size.width / viewBox.width, size.height / viewBox.height);
}

export interface IZoomRange {
  readonly min: number;
  readonly max: number;
}

/** The boxes of a board's views: one and the same unless only the flat one turns. */
export interface IViewBoxes {
  readonly raised: ViewBox;
  readonly flat: ViewBox;
}

/**
 * The flat view covers the board as it lies there. The raised views keep the box
 * of the board that is not turned, unless it opens on half a heading: its level
 * rows are longer than that box is wide.
 */
export function viewBoxesOf(size: IBoardSize): IViewBoxes {
  const home = homeHeading(size);
  const flat = buildMapViewBox(size, home);
  const same = home === 0 || standsOnPoint(home);
  return { flat, raised: same ? flat : buildMapViewBox(size) };
}

/**
 * The zooms the drawn box may take, at a limit for boards up to Long. The ends
 * of both views lie at one size on the screen, the closest and the furthest
 * either allows, so a change of view keeps both. Before the map is laid out
 * the boxes count as drawn at one scale.
 */
export function zoomRange(
  drawn: ViewBox,
  { raised, flat }: IViewBoxes,
  limit: number,
  viewport: { readonly width: number; readonly height: number } | null,
): IZoomRange {
  const drawnScale = viewport ? fitScale(drawn, viewport) : 0;
  const ratio = (box: ViewBox) =>
    viewport && drawnScale > 0 ? fitScale(box, viewport) / drawnScale : 1;
  const long = flat === raised ? LONG_VIEW : LONG_FLAT_VIEW;
  return {
    min: ZOOM_MIN * Math.min(ratio(raised), ratio(flat)),
    max:
      limit *
      Math.max(
        furtherZoom(raised, LONG_VIEW) * ratio(raised),
        furtherZoom(flat, long) * ratio(flat),
      ),
  };
}

/**
 * A point of the screen in the units of the camera's pan, which are world
 * units at zoom 1. A pan by the difference of two such points moves the board
 * by the distance between them on the screen, at any zoom. Before the map is
 * laid out a pixel counts as one unit.
 */
export function screenPointInPanUnits(
  point: CameraPoint,
  viewBox: ViewBox,
  size: { readonly width: number; readonly height: number } | null,
): CameraPoint {
  const scale = size ? fitScale(viewBox, size) : 0;
  return scale > 0 ? { x: point.x / scale, y: point.y / scale } : point;
}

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
  const k = fitScale(viewBox, size);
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
  const k0 = fitScale(from, size);
  const k1 = fitScale(to, size);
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
  const fit = fitScale(viewBox, svgBounds);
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

/**
 * World units kept around the units when the camera fits them: the
 * outermost unit's own hex plus about 1.5 hexes of board beyond it.
 */
export const FIT_PADDING = HEX_SIZE + 1.5 * HEX_HEIGHT;

/** The fit never zooms in past this on-screen token size (px). */
export const FIT_MAX_TOKEN_PX = 64;

/** Leave room for manual inspection even on a tightly clustered board. */
const FIT_MAX_ZOOM = 2;

/**
 * The default camera: the given hexes (the units the viewer may know
 * about) framed with FIT_PADDING, zoomed in no further than a token of
 * FIT_MAX_TOKEN_PX or FIT_MAX_ZOOM. Only a framed movement area or compact
 * units blocked by controls can pull back past whole-board zoom (1). The units are
 * framed inside the part of the viewport the map's own overlays (`insets`,
 * rects relative to the viewport) leave clear; with no clear area, the
 * whole board. Null with no hexes or no laid-out viewport: the caller
 * keeps the whole-board view.
 */
export function fitCameraToHexes({
  hexes,
  layers,
  viewBox,
  viewport,
  insets = [],
  compact = false,
  focus = false,
  aiming = false,
  around = false,
  maxZoom = Infinity,
}: {
  readonly hexes: readonly ICameraFitHex[];
  readonly layers: CameraLayerProjection;
  readonly viewBox: ViewBox;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly insets?: readonly ViewportFrame[];
  readonly compact?: boolean;
  readonly focus?: boolean;
  /** Reserve space for screen-sized shot badges at the viewport edge. */
  readonly aiming?: boolean;
  /** Slide between the single controls. A pad in the corner of a small phone
   * would otherwise cost the whole column above it. */
  readonly around?: boolean;
  readonly maxZoom?: number;
}): { readonly pan: CameraPoint; readonly zoom: number } | null {
  const framed = hexes.filter((hex) => !isClearOnlyFitHex(hex));
  if (framed.length === 0 || !(viewport.width > 0 && viewport.height > 0)) {
    return null;
  }
  // A wheel midway up one side leaves all the space above and below it
  // playable. Use individual control rectangles instead of losing a column.
  const slides = focus || aiming || around;
  const frame = insetFitViewport(viewport, slides ? [] : insets);
  if (!frame) return { pan: { x: 0, y: 0 }, zoom: 1 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const points = framed.map((hex) => cameraHexCenter(hex, layers));
  const clearPoints = focus
    ? hexes
        .filter((hex) => isClearOnlyFitHex(hex))
        .map((hex) => cameraHexCenter(hex, layers))
    : [];
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const k = fitScale(viewBox, viewport); // at zoom 1
  // Keep one complete neighboring hex available at phone scale. The HUD
  // rectangles have already been taken out of the usable frame.
  const padding = aiming
    ? FIT_PADDING
    : focus
      ? HEX_SIZE + 4
      : compact
        ? HEX_HEIGHT + HEX_SIZE / 2
        : FIT_PADDING;
  const fitZoom = Math.min(
    frame.width / (k * (maxX - minX + 2 * padding)),
    frame.height / (k * (maxY - minY + 2 * padding)),
  );
  // The token cap limits zooming in; it never zooms out past the board.
  // Allow a little more room for the miniature and its name at normal play zoom.
  const tokenCapZoom = layers.tabletop
    ? 112 / (HEX_WIDTH * k)
    : FIT_MAX_TOKEN_PX / (MECH_SPRITE_DIAMETER * k);
  const reachableView = (limit = maxZoom) =>
    nearestClearView({
      points,
      insets,
      viewport,
      viewBox,
      k,
      maxZoom: Math.min(limit, maxZoom, tokenCapZoom),
    });
  if (fitZoom <= 1) {
    // A landscape dock can hide a reachable cell even at whole-board zoom.
    // Keep the scale and slide into free space between the actual controls.
    const whole = { pan: { x: 0, y: 0 }, zoom: 1 };
    if (!compact || !insets.length) return whole;
    const preferred = {
      x: ((minX + maxX) / 2 - viewBox.x - viewBox.width / 2) * k,
      y: ((minY + maxY) / 2 - viewBox.y - viewBox.height / 2) * k,
    };
    const placed = focusPlacement({
      points,
      clearPoints,
      insets,
      viewport,
      scale: k,
      edge: HEX_SIZE * k,
      preferred,
    });
    if (placed === preferred) return whole;
    const slide = placed && {
      x: (placed.x - preferred.x) / k,
      y: (placed.y - preferred.y) / k,
    };
    const pan = slide && clampPanToViewBox(slide, 1, viewBox);
    const slid = pan ? { zoom: 1, pan } : whole;
    // The pan limit can push a piece back under the control it slid out from.
    const kept = pan && pan.x === slide.x && pan.y === slide.y;
    if (kept || (slides && !aiming) || framed.some(isDestination)) return slid;
    return reachableView() ?? slid;
  }
  let zoom = clamp(
    Math.min(fitZoom, tokenCapZoom, maxZoom),
    1,
    focus ? COMPACT_ZOOM_MAX : compact ? ZOOM_MAX : FIT_MAX_ZOOM,
  );
  let offset: CameraPoint = { x: 0, y: 0 };
  if (slides) {
    // Preserve the full centre of the screen. A destination or an adjacent
    // teammate under a measured corner control first slides the view within
    // the room the destinations leave; only then does the view shrink.
    const destinations = framed.some(isDestination);
    const placement = (candidate: number, reserveBadges = aiming) =>
      focusPlacement({
        points,
        clearPoints,
        insets,
        viewport,
        scale: candidate * k,
        edge: Math.max(reserveBadges ? 34 : 0, padding * candidate * k),
        minimumClearance: reserveBadges ? 28 : 0,
        alignBelowControls: destinations,
      });
    let placed = placement(zoom);
    if (!placed) {
      // A dock can leave less than a board between the controls. Only
      // destinations and firing lines may need a wider view.
      const pullBack = destinations || (aiming && !placement(1, false));
      let lo = pullBack ? ZOOM_MIN : 1,
        hi = zoom;
      for (let n = 0; n < 12; n++) {
        const trial = (lo + hi) / 2;
        if (placement(trial)) lo = trial;
        else hi = trial;
      }
      zoom = lo;
      // On the tightest phones there may be no room for a badge beside
      // every miniature. Keep the pieces themselves clear first.
      placed = placement(zoom) ?? (aiming ? placement(zoom, false) : null);
      if (!placed && zoom < 1) zoom = 1;
    }
    offset = placed ?? offset;
  }
  // Centre the units on the clear frame: its offset from the viewport's
  // centre, in screen px, is offset / k in pan units.
  const requested = {
    x:
      (viewBox.x + viewBox.width / 2 - (minX + maxX) / 2) * zoom +
      (frame.x + frame.width / 2 - viewport.width / 2 + offset.x) / k,
    y:
      (viewBox.y + viewBox.height / 2 - (minY + maxY) / 2) * zoom +
      (frame.y + frame.height / 2 - viewport.height / 2 + offset.y) / k,
  };
  const pan = clampPanToViewBox(requested, zoom, viewBox);
  if (aiming && (pan.x !== requested.x || pan.y !== requested.y)) {
    // A clear slide outside the pan limit may put a target under the wheel
    // when clamped. Check reachable gaps before shrinking the board further.
    const reachable = reachableView(Math.max(1, zoom));
    if (reachable) return reachable;
  }
  return { pan, zoom };
}

/**
 * A fresh phone camera may turn one hexside in either direction. This moves
 * opposing deployments onto the long axis without turning the home force
 * upside down. Ties favor north. Keep a player's own heading once they turn.
 */
export type BoardFraming = 'standard' | 'adaptive' | 'fixed' | 'focus';
interface IBoardFit {
  readonly rotation: MapIsometricRotationStep;
  readonly target: NonNullable<ReturnType<typeof fitCameraToHexes>>;
}

/**
 * Zoom another heading must gain before the board turns to it. The shot panel
 * comes and goes with every order and shifts the best heading by a few percent;
 * without this the whole board is drawn anew for each turn there and back.
 * A heading at zoom 1 fits nothing, so it is not worth keeping: north wins.
 */
const TURN_GAIN = 1.05;

type BoardInput = Parameters<typeof fitCameraToHexes>[0] & {
  readonly phone?: boolean;
  readonly board?: readonly IHexCoordinate[];
};

/** An off-centre deployment can push the bottom row behind the turn buttons.
 * Fit the vertical board span between rails only if it already fits on screen.
 * Keep the closer formation framing for larger maps and explicit focus. */
function clearTurnButtons(input: BoardInput, fit: IBoardFit): IBoardFit {
  const { board, viewport, insets = [], viewBox } = input;
  if (
    !board?.length ||
    viewport.width <= viewport.height ||
    !input.layers.tabletop ||
    input.aiming
  )
    return fit;
  const frame = insetFitViewport(viewport, insets);
  if (!frame) return fit;
  const layers = { ...input.layers, isometricRotationStep: fit.rotation };
  let first = Infinity,
    last = -Infinity;
  for (const hex of board) {
    const { y } = cameraHexCenter(hex, layers);
    first = Math.min(first, y);
    last = Math.max(last, y);
  }
  const half = (HEX_HEIGHT * TABLETOP_DEPTH) / 2;
  const top = first - half,
    bottom = last + half + EDGE_ROOM;
  const k = fitScale(viewBox, viewport);
  const { zoom, pan } = fit.target;
  const span = bottom - top;
  if (span * k * zoom > viewport.height || frame.height < span * k) return fit;
  const scale = Math.min(zoom, (frame.height - 4) / (span * k));
  const y = clamp(
    pan.y,
    (frame.y + 2 - viewport.height / 2) / k - top * scale,
    (frame.y + frame.height - 2 - viewport.height / 2) / k - bottom * scale,
  );
  return {
    rotation: fit.rotation,
    target: { zoom: scale, pan: { x: (pan.x * scale) / zoom, y } },
  };
}

export function fitBoardCamera(
  input: BoardInput,
  mode: BoardFraming,
): IBoardFit | null {
  // Choose the heading from the units. A fast mover can reach the entire
  // board, leaving a tie on every axis and turning the view each order.
  const destinations = input.hexes.filter(isDestination);
  const units = destinations.length
    ? input.hexes.filter((h) => !isDestination(h))
    : input.hexes;
  const rotate =
    mode === 'adaptive' && input.layers.projectionMode === 'tabletop';
  const candidates = rotate
    ? ([0, 1, 5] as const)
    : [input.layers.isometricRotationStep];
  let best: IBoardFit | null = null;
  const worth = ({ rotation, target }: IBoardFit): number =>
    rotation === input.layers.isometricRotationStep && target.zoom > 1
      ? target.zoom * TURN_GAIN
      : target.zoom;
  for (const rotation of candidates) {
    const target = fitCameraToHexes({
      ...input,
      hexes: units,
      layers: { ...input.layers, isometricRotationStep: rotation },
      compact: mode !== 'standard',
      focus: mode === 'focus',
    });
    if (!target) continue;
    const fit = { rotation, target };
    if (!best || worth(fit) > worth(best) + 1e-6) best = fit;
  }
  if (best && mode !== 'focus') best = clearTurnButtons(input, best);
  if (!best || !destinations.length) return best;
  const layers = { ...input.layers, isometricRotationStep: best.rotation };
  const visible = overscanViewBox(
    cameraViewBox({ ...best.target, viewBox: input.viewBox }),
    input.viewport,
    0,
  );
  if (!clipsDestination(destinations, layers, visible, input)) return best;
  // On a phone use the space between corner buttons for the outer
  // columns. Wide boards have room to keep names beside the pieces and
  // reserve the full height of the order and round controls.
  const target = fitCameraToHexes({
    ...input,
    layers,
    compact: true,
    focus:
      input.phone ||
      input.viewport.width < input.viewport.height ||
      best.target.zoom === 1,
    maxZoom: best.target.zoom,
  });
  return target ? { rotation: best.rotation, target } : best;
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
  const world = cameraHexCenter(hex, layers);
  return clampPanToViewBox(
    { x: -world.x * targetZoom, y: -world.y * targetZoom },
    targetZoom,
    viewBox,
  );
}
