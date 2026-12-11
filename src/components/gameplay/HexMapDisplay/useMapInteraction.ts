/**
 * Map Interaction Hook
 *
 * Encapsulates pan, zoom, and touch gesture state for the hex map SVG.
 * Originally extracted from HexMapDisplay.tsx for modularity; extended
 * by `add-minimap-and-camera-controls` to expose explicit `panBy`,
 * `zoomTo(scale, cursorPoint)`, and `centerOn(hexCoord)` actions so the
 * minimap, the keyboard hotkey layer, and the unit-focus double-click
 * can drive the camera through a single, testable surface.
 *
 * Why a hook and not a store:
 *   - Pan/zoom state is tightly scoped to the map subtree — hoisting
 *     to Zustand would trigger whole-tree re-renders on every scroll.
 *   - The minimap consumes the same `useCameraControls` facade the
 *     keyboard layer uses (see `src/hooks/useCameraControls.ts`), so
 *     tests and components share a single contract.
 *
 * Audit 2026-06-09 G (remediation W5.1a) hardening:
 *   - Every action/handler reads volatile camera state through
 *     latest-value refs, so the function identities are stable across
 *     pan/zoom events. Identity churn used to re-fire downstream
 *     effects (lens applicator, hotkey re-attach) on every camera
 *     event and defeated the HexCell memo chain.
 *   - `centerOn` projects the target hex through the SAME transform
 *     the render layer applies (`projectMapPoint`), so isometric
 *     centering lands the viewport on the hex's projected position.
 *   - Wheel/touchmove are bound as non-passive NATIVE listeners on
 *     the SVG — React attaches its synthetic wheel/touch listeners
 *     passively at the root, which made `e.preventDefault()` a no-op.
 */

import {
  useCallback,
  useState,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
} from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';

import type { CameraTarget } from './useMapInteraction.actions';
import type {
  ITouchEventLike,
  IWheelEventLike,
} from './useMapInteraction.events';

import { useMapCameraActions } from './useMapInteraction.actions';
import {
  buildMapViewBox,
  cameraViewBox,
  fitCameraToHexes,
  formatViewBox,
  overscanViewBox,
  transformedViewBoxForCamera,
  type CameraPoint,
  type ViewBox,
} from './useMapInteraction.camera';
import {
  CENTER_EASE_MS,
  FOCUS_BUMP_ZOOM,
  FOCUS_MIN_ZOOM,
  ZOOM_MAX,
  ZOOM_MIN,
} from './useMapInteraction.constants';
import { measureFitInsets } from './useMapInteraction.fitInsets';
import { useMapGesturePreview } from './useMapInteraction.gesturePreview';
import { useMapInteractionHandlers } from './useMapInteraction.handlers';
import {
  useCenterEaseRef,
  useLatestMapInteractionRefs,
  useMapDragRefs,
} from './useMapInteraction.refs';
import {
  useMapLayerState,
  type IMapLayerInteractionState,
} from './useMapLayerState';

export { CENTER_EASE_MS, FOCUS_BUMP_ZOOM, FOCUS_MIN_ZOOM, ZOOM_MAX, ZOOM_MIN };
export type {
  ITouchEventLike,
  ITouchPointLike,
  IWheelEventLike,
} from './useMapInteraction.events';

/**
 * Structural subset shared by React synthetic and native wheel events.
 * The handlers only touch these members, so accepting the subset lets
 * the same callback serve the JSX prop AND the non-passive native
 * listener without unsafe casts.
 */

/** Structural touch point — see `IWheelEventLike` for the rationale. */

/** Structural subset shared by React synthetic and native touch events. */

/**
 * Zoom bounds — per `add-minimap-and-camera-controls` task 1.3. The
 * previous Phase-1 hook clamped to [0.5, 3]; the new spec tightens
 * that so the camera never zooms out so far the minimap becomes
 * redundant nor so far in that a single hex fills the screen.
 */

/**
 * Per task 7.2: double-click focus on a low-zoom camera (< 0.6) bumps
 * zoom to 0.8 before centering, so the focused unit is legible after
 * the camera lands.
 */

/**
 * Per task 7.3 / spec "center animation eases over 200ms". Used by
 * `centerOn` to interpolate pan when the user has not requested
 * reduced motion.
 */

/**
 * Clamp helper — used both for zoom and (indirectly, via
 * `clampPanToMap`) for pan. Keeping this inline avoids pulling in a
 * math utility for a two-line function.
 */
/**
 * Pure camera-state reducer used by `useCameraControls` unit tests.
 * Exposed so tests can assert on the math without rendering the SVG.
 *
 * Given the current viewBox (in world units), zoom, and pan (in
 * screen pixels), compute the world-space origin the SVG `viewBox`
 * attribute will report. The main map uses this same math via
 * `transformedViewBox` below.
 */
export interface ICameraState {
  readonly viewBox: ViewBox;
  readonly zoom: number;
  readonly pan: CameraPoint;
}

/**
 * Compute the screen-space location of the SVG's logical origin
 * given a camera state. Helper for `zoomTo` cursor-anchoring math.
 */
export function worldToScreen(
  world: { x: number; y: number },
  camera: ICameraState,
  viewportSize: { width: number; height: number },
): { x: number; y: number } {
  const scale = 1 / camera.zoom;
  const renderedWidth = camera.viewBox.width * scale;
  const renderedHeight = camera.viewBox.height * scale;
  const originX =
    camera.viewBox.x -
    camera.pan.x * scale +
    (camera.viewBox.width - renderedWidth) / 2;
  const originY =
    camera.viewBox.y -
    camera.pan.y * scale +
    (camera.viewBox.height - renderedHeight) / 2;
  const sx = ((world.x - originX) / renderedWidth) * viewportSize.width;
  const sy = ((world.y - originY) / renderedHeight) * viewportSize.height;
  return { x: sx, y: sy };
}

export interface MapInteractionState extends IMapLayerInteractionState {
  svgRef: React.RefObject<SVGSVGElement | null>;
  /**
   * Wrapper `<div>` around the svg, on its own compositor layer. Camera
   * gestures move it with a CSS transform and commit `pan`/`zoom` (and
   * so `transformedViewBox`) when the gesture ends.
   */
  cameraLayerRef: React.RefObject<HTMLDivElement | null>;
  /** Empty in-flow svg that sets the map's layout box (the viewport). */
  viewportSizerRef: React.RefObject<SVGSVGElement | null>;
  /** Laid-out viewport size; null until measured (and always in jsdom). */
  viewportSize: { readonly width: number; readonly height: number } | null;
  /** The camera's viewBox for a viewport-sized svg. */
  transformedViewBox: string;
  /**
   * What the svg renders: `transformedViewBox` widened by `overscan` px
   * of board on every side (the svg box is that much larger and the map
   * container clips it). Equal to `transformedViewBox` when overscan is 0.
   */
  renderedViewBox: string;
  /** Px of board drawn past each viewport edge for camera gestures. */
  overscan: number;
  viewBox: ViewBox;
  zoom: number;
  pan: CameraPoint;
  /**
   * Set the camera directly (map buttons). An updater receives the live
   * value, which a gesture in flight may have moved ahead of `zoom`/`pan`;
   * the change commits at once and cancels a pending wheel commit.
   */
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  setPan: React.Dispatch<React.SetStateAction<CameraPoint>>;
  /**
   * Pan the camera by the given screen-space delta (pixels). Used by
   * the keyboard layer (WASD/arrows) and by the minimap drag handler.
   * The camera is clamped so the map's bounds stay within the
   * viewport.
   */
  panBy: (dx: number, dy: number) => void;
  /**
   * Set zoom to an absolute scale, anchoring the world point that was
   * previously under `cursorPoint` (in screen coordinates relative to
   * the SVG) to the same screen location after the zoom. If no
   * cursorPoint is provided, zoom in place (center anchoring).
   */
  zoomTo: (nextZoom: number, cursorPoint?: { x: number; y: number }) => void;
  /** Zoom by a factor of the live zoom (keyboard `+`/`-`). */
  zoomBy: (factor: number) => void;
  /**
   * Center the camera on a hex coordinate. Eases over 200ms unless
   * the user requests reduced motion (or `animate: false` is passed).
   * If current zoom is below FOCUS_MIN_ZOOM, zoom is bumped to
   * FOCUS_BUMP_ZOOM first.
   */
  centerOn: (
    hex: IHexCoordinate,
    opts?: { animate?: boolean; bumpLowZoom?: boolean },
  ) => void;
  /**
   * Back to the default camera (Reset View): rotation 0, framed on the
   * units the viewer may know about, or the whole board with none.
   */
  resetView: () => void;
  handleWheel: (e: IWheelEventLike) => void;
  /** Records the mouse/pen pointer id so a drag can capture it. */
  handlePointerDown: (e: React.PointerEvent) => void;
  handleMouseDown: (e: React.MouseEvent) => void;
  handleMouseMove: (e: React.MouseEvent) => void;
  handleMouseUp: () => void;
  /** Ends an uncaptured drag; a captured one continues off the map. */
  handleMouseLeave: () => void;
  /** pointercancel / lostpointercapture: end the mouse or pen gesture. */
  handlePointerEnd: (e: React.PointerEvent) => void;
  handleKeyDown: (e: React.KeyboardEvent) => void;
  handleTouchStart: (e: ITouchEventLike) => void;
  handleTouchMove: (e: ITouchEventLike) => void;
  handleTouchEnd: () => void;
}

const NO_FIT_HEXES: readonly IHexCoordinate[] = [];

/**
 * Hook — owns camera state for the hex map. `radius` is the map
 * radius in hexes; the world-space viewBox is derived from it.
 * `fitHexes` are the hexes the default camera frames (the units the
 * viewer may know about); with none it shows the whole board.
 */
export function useMapInteraction(
  radius: number,
  initialProjectionMode: MapProjectionMode = 'topDown',
  fitHexes: readonly IHexCoordinate[] = NO_FIT_HEXES,
): MapInteractionState {
  // Derived, not state: the first render already has the board's
  // viewBox (an effect used to set it, costing a second full render).
  const viewBox = useMemo<ViewBox>(() => buildMapViewBox(radius), [radius]);
  const [pan, setPanState] = useState<CameraPoint>({ x: 0, y: 0 });
  const [zoom, setZoomState] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const layerInteraction = useMapLayerState(initialProjectionMode);
  const refs = useLatestMapInteractionRefs({
    viewBox,
    pan,
    zoom,
    layerInteraction,
  });
  const dragRefs = useMapDragRefs();
  const { easeRafRef } = useCenterEaseRef();

  // ---------------------------------------------------------------
  // Latest-value refs (audit 2026-06-09 G, W5.1a). Handlers read the
  // camera through these instead of closing over render-scoped state,
  // which keeps every returned function identity-stable across
  // pan/zoom events. The refs are re-synced on every render so an
  // external `setZoom`/`setPan` (both exposed below) stays visible to
  // the handlers too.
  // ---------------------------------------------------------------

  // Drag/gesture bookkeeping is handler-internal and never rendered,
  // so plain refs (not state) avoid re-render churn during drags.

  // Track mid-flight ease animations so a new centerOn call can
  // cancel the previous one cleanly.

  const preview = useMapGesturePreview({
    pan,
    zoom,
    viewBox,
    panRef: refs.panRef,
    zoomRef: refs.zoomRef,
    viewBoxRef: refs.viewBoxRef,
    setPan: setPanState,
    setZoom: setZoomState,
  });
  const { cameraLayerRef, viewportSizerRef } = preview;

  const {
    clampPan,
    moveLiveCamera,
    setCamera,
    setPan,
    setZoom,
    panBy,
    zoomTo,
    zoomBy,
    zoomedCamera,
    centerOn,
  } = useMapCameraActions({
    preview,
    dragRefs,
    ...refs,
    easeRafRef,
  });
  const {
    handleWheel,
    handlePointerDown,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleMouseLeave,
    handlePointerEnd,
    handleKeyDown,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  } = useMapInteractionHandlers({
    preview,
    panRef: refs.panRef,
    zoomRef: refs.zoomRef,
    layerInteractionRef: refs.layerInteractionRef,
    dragRefs,
    clampPan,
    zoomedCamera,
    moveLiveCamera,
  });

  const fitHexesRef = useRef(fitHexes);
  fitHexesRef.current = fitHexes;
  const { viewportRect, viewportSize } = preview;
  const { layerInteractionRef, panRef, viewBoxRef, zoomRef } = refs;
  const fittedCamera = useCallback(
    (isometricRotationStep: MapIsometricRotationStep) => {
      const rect = viewportRect();
      if (!rect) return null;
      return fitCameraToHexes({
        hexes: fitHexesRef.current,
        layers: {
          projectionMode: layerInteractionRef.current.projectionMode,
          isometricRotationStep,
        },
        viewBox: viewBoxRef.current,
        viewport: rect,
        // The overlays over the map (its container holds the camera layer)
        // as laid out now, so the fit follows the layout at every size.
        insets: measureFitInsets(cameraLayerRef.current?.parentElement, rect),
      });
    },
    [cameraLayerRef, layerInteractionRef, viewBoxRef, viewportRect],
  );

  // The default camera fits the units once: on mount, or when units (or a
  // laid-out viewport) first arrive. A layout effect, so the fit commits in
  // the same pre-paint pass that measures the viewport and the whole board
  // never paints first. Unit moves never re-fit, and neither does a new map
  // (a radius change) on the same mount: it keeps the current camera. A
  // viewport resize does re-fit while the camera is still the fit, so a
  // rotated phone or resized window doesn't keep a framing made for another
  // size (units under the overlays); once the user moves the camera, it's
  // theirs.
  const fittedOnceRef = useRef(false);
  const defaultFitRef = useRef<{
    readonly camera: CameraTarget;
    readonly width: number;
    readonly height: number;
  } | null>(null);
  const applyFit = useCallback(
    (target: CameraTarget, rect: { width: number; height: number }) => {
      defaultFitRef.current = {
        camera: target,
        width: rect.width,
        height: rect.height,
      };
      setCamera(target);
    },
    [setCamera],
  );
  useLayoutEffect(() => {
    if (fittedOnceRef.current) {
      const fit = defaultFitRef.current;
      if (
        !fit ||
        !viewportSize ||
        (viewportSize.width === fit.width && viewportSize.height === fit.height)
      ) {
        return;
      }
      if (
        panRef.current !== fit.camera.pan ||
        zoomRef.current !== fit.camera.zoom
      ) {
        defaultFitRef.current = null;
        return;
      }
    } else if (
      // A camera the user already moved stays where they put it.
      panRef.current.x !== 0 ||
      panRef.current.y !== 0 ||
      zoomRef.current !== 1
    ) {
      fittedOnceRef.current = true;
      return;
    }
    const rect = viewportRect();
    const target = fittedCamera(
      layerInteractionRef.current.isometricRotationStep,
    );
    if (!target || !rect) return;
    fittedOnceRef.current = true;
    applyFit(target, rect);
  }, [
    fitHexes,
    viewportSize,
    viewportRect,
    fittedCamera,
    applyFit,
    layerInteractionRef,
    panRef,
    zoomRef,
  ]);

  const resetView = useCallback(() => {
    layerInteractionRef.current.setIsometricRotationStep(0);
    const rect = viewportRect();
    const target = fittedCamera(0);
    if (target && rect) applyFit(target, rect);
    else setCamera({ pan: { x: 0, y: 0 }, zoom: 1 });
  }, [applyFit, fittedCamera, layerInteractionRef, setCamera, viewportRect]);

  // Audit 2026-06-09 G (W5.1a): React 17+ registers its synthetic
  // wheel/touch listeners as PASSIVE at the root, so calling
  // `preventDefault()` inside an `onWheel`/`onTouchMove` JSX prop is
  // a no-op — the page scrolled along with every map zoom / touch
  // pan. Bind non-passive NATIVE listeners on the SVG instead (the
  // JSX props for these two events were removed from HexMapDisplay).
  // Handlers are identity-stable, so this binds once per mount.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const wheelListener = (e: WheelEvent): void => handleWheel(e);
    const touchMoveListener = (e: TouchEvent): void => handleTouchMove(e);
    svg.addEventListener('wheel', wheelListener, { passive: false });
    svg.addEventListener('touchmove', touchMoveListener, { passive: false });
    return () => {
      svg.removeEventListener('wheel', wheelListener);
      svg.removeEventListener('touchmove', touchMoveListener);
    };
  }, [handleWheel, handleTouchMove]);

  // Clean up any pending ease animation on unmount so we don't leak
  // a RAF callback into a stale component.
  useEffect(() => {
    return () => {
      if (easeRafRef.current !== null) {
        cancelAnimationFrame(easeRafRef.current);
        easeRafRef.current = null;
      }
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- Mutable RAF-id holder, not a DOM ref; cleanup must cancel the latest frame.
  }, []);

  const transformedViewBox = useMemo(() => {
    return transformedViewBoxForCamera({ pan, viewBox, zoom });
  }, [viewBox, zoom, pan]);
  const { overscan } = preview;
  const renderedViewBox = useMemo(
    () =>
      overscan > 0 && viewportSize && viewBox.width > 0 && viewBox.height > 0
        ? formatViewBox(
            overscanViewBox(
              cameraViewBox({ pan, viewBox, zoom }),
              viewportSize,
              overscan,
            ),
          )
        : transformedViewBox,
    [overscan, pan, transformedViewBox, viewBox, viewportSize, zoom],
  );

  // Memoize the returned object so consumers (e.g. HexMapDisplay's
  // `onInteractionReady` effect in GameplayLayout) see a stable
  // identity across renders. Without this, every render produced a
  // fresh object, which caused the parent's `setMapInteraction` effect
  // to fire on every render — an infinite loop that hung the
  // gameplay smoke test and cancelled CI at the 20-min ceiling.
  // The action/handler entries are individually identity-stable (see
  // the latest-value refs above), so downstream effects can key on
  // them without churning per camera event.
  return useMemo(
    () => ({
      svgRef,
      cameraLayerRef,
      viewportSizerRef,
      viewportSize,
      transformedViewBox,
      renderedViewBox,
      overscan,
      viewBox,
      zoom,
      pan,
      setZoom,
      setPan,
      ...layerInteraction,
      panBy,
      zoomTo,
      zoomBy,
      centerOn,
      resetView,
      handleWheel,
      handlePointerDown,
      handleMouseDown,
      handleMouseMove,
      handleMouseUp,
      handleMouseLeave,
      handlePointerEnd,
      handleKeyDown,
      handleTouchStart,
      handleTouchMove,
      handleTouchEnd,
    }),
    [
      cameraLayerRef,
      viewportSizerRef,
      viewportSize,
      transformedViewBox,
      renderedViewBox,
      overscan,
      viewBox,
      zoom,
      pan,
      setZoom,
      setPan,
      layerInteraction,
      panBy,
      zoomTo,
      zoomBy,
      centerOn,
      resetView,
      handleWheel,
      handlePointerDown,
      handleMouseDown,
      handleMouseMove,
      handleMouseUp,
      handleMouseLeave,
      handlePointerEnd,
      handleKeyDown,
      handleTouchStart,
      handleTouchMove,
      handleTouchEnd,
    ],
  );
}
