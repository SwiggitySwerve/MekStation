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
 *     effects (map integration, hotkey re-attach) on every camera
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
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import type { CameraTarget } from './useMapInteraction.actions';
import type { ViewportFrame } from './useMapInteraction.fitInsets';

import { useBoardSize } from '../useBoardSize';
import { homeHeading } from './projection';
import {
  createTabletopProjection,
  type ITabletopSurface,
} from './tabletopProjection';
import { useMapCameraActions } from './useMapInteraction.actions';
import {
  buildMapViewBox,
  cameraViewBox,
  fitBoardCamera,
  type BoardFraming,
  formatViewBox,
  overscanViewBox,
  transformedViewBoxForCamera,
  type CameraPoint,
  type CameraState,
  zoomRange,
  type ViewBox,
} from './useMapInteraction.camera';
import { COMPACT_ZOOM_MAX, ZOOM_MAX } from './useMapInteraction.constants';
import {
  useMapControlInsets,
  type IControlInsetOptions,
} from './useMapInteraction.controlInsets';
import { useMapGesturePreview } from './useMapInteraction.gesturePreview';
import {
  useMapInteractionHandlers,
  type MapInteractionHandlers,
} from './useMapInteraction.handlers';
import {
  type IDefaultCameraFit,
  useCenterEaseRef,
  useLatestMapInteractionRefs,
  useMapDragRefs,
} from './useMapInteraction.refs';
import { useHeadingPivot } from './useMapInteraction.rotationPivot';
import {
  useMapLayerState,
  type IMapLayerInteractionState,
} from './useMapLayerState';

export interface MapInteractionState
  extends IMapLayerInteractionState, MapInteractionHandlers {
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
  /** Control bounds in screen pixels, including after a manual pan. */
  readonly controlInsets?: readonly ViewportFrame[];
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
   * False only for the first commit, which lays out the map's box and its
   * controls for the default camera to measure. The board waits for that
   * camera, so it is drawn once, at the heading the fit picks.
   */
  readonly framed?: boolean;
  /** The camera an ease to a hex left from, while it runs. */
  easeFrom?: CameraState | null;
  /**
   * Set the camera directly (map buttons). An updater receives the live
   * value, which a gesture in flight may have moved ahead of `zoom`/`pan`;
   * the change commits at once and cancels a pending wheel commit.
   */
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  setPan: React.Dispatch<React.SetStateAction<CameraPoint>>;
  /**
   * Pan the camera by the given delta in camera units (a screen-pixel step
   * divided by the fit scale). Used by the keyboard layer (WASD/arrows) and by
   * the minimap drag handler.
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
   * Back to the default camera (Reset View): a fresh fit, from `homeHeading`, on
   * the units the viewer may know about, or the whole board with none.
   */
  resetView: () => void;
}

const NO_FIT_HEXES: readonly IHexCoordinate[] = [];

interface IMapInteractionOptions extends IControlInsetOptions {
  readonly framing?: BoardFraming;
  readonly phone?: boolean;
  /** Frame the board round each control instead of beside all of them. */
  readonly around?: boolean;
  readonly focusId?: string | null;
  readonly defaultFrameKey?: string | null;
  readonly initialFiringArcs?: boolean;
  readonly automaticArcs?: boolean;
}

/**
 * Hook — owns camera state for the hex map. The world-space viewBox is
 * derived from the board's size, and so is the heading it opens on.
 * `fitHexes` are the hexes the default camera frames (the units the
 * viewer may know about); with none it shows the whole board.
 */
export function useMapInteraction(
  givenSize: IBoardSize,
  initialProjectionMode: MapProjectionMode = 'topDown',
  fitHexes: readonly IHexCoordinate[] = NO_FIT_HEXES,
  surface?: ITabletopSurface,
  onInteractionReady?: (controls: MapInteractionState) => void,
  {
    framing = 'standard',
    phone = false,
    around = false,
    focusId = null,
    defaultFrameKey = null,
    initialFiringArcs,
    automaticArcs,
    ...insetOptions
  }: IMapInteractionOptions = {},
): MapInteractionState {
  // Derived, not state: the first render already has the board's
  // viewBox (an effect used to set it, costing a second full render).
  const size = useBoardSize(givenSize);
  const home = homeHeading(size);
  const [pan, setPanState] = useState<CameraPoint>({ x: 0, y: 0 });
  const [zoom, setZoomState] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const {
    layers: layerInteraction,
    fitHeading,
    manualHeading,
  } = useMapLayerState(
    initialProjectionMode,
    home,
    initialFiringArcs,
    automaticArcs,
  );
  const { projectionMode, isometricRotationStep } = layerInteraction;
  // The flat view covers the board as it lies there.
  const viewBoxes = useMemo(() => {
    const raised = buildMapViewBox(size);
    return { raised, flat: home ? buildMapViewBox(size, home) : raised };
  }, [size, home]);
  const viewBox =
    projectionMode === 'topDown' ? viewBoxes.flat : viewBoxes.raised;
  const hexes = surface?.hexes;
  const terrainLookup = surface?.terrainLookup;
  const tabletop = useMemo(
    () =>
      projectionMode === 'tabletop' && hexes && terrainLookup
        ? createTabletopProjection(hexes, terrainLookup, isometricRotationStep)
        : null,
    [projectionMode, hexes, terrainLookup, isometricRotationStep],
  );
  const refs = useLatestMapInteractionRefs({
    viewBox,
    pan,
    zoom,
    layerInteraction: { ...layerInteraction, tabletop },
  });
  const dragRefs = useMapDragRefs();
  const { easeRafRef } = useCenterEaseRef();

  const preview = useMapGesturePreview({
    pan,
    zoom,
    viewBox,
    panRef: refs.panRef,
    zoomRef: refs.zoomRef,
    viewBoxRef: refs.viewBoxRef,
    easeRafRef,
    setPan: setPanState,
    setZoom: setZoomState,
  });
  const { cameraLayerRef, viewportSizerRef } = preview;
  const zoomLimit = framing === 'standard' ? ZOOM_MAX : COMPACT_ZOOM_MAX;
  const { viewportRect, viewportSize } = preview;
  const zoomEnds = useCallback(
    () => zoomRange(viewBox, viewBoxes, zoomLimit, viewportRect()),
    [viewBox, viewBoxes, zoomLimit, viewportRect],
  );

  const {
    clampPan,
    pointerInPanUnits,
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
    zoomEnds,
    preview,
    dragRefs,
    ...refs,
    easeRafRef,
  });
  const handlers = useMapInteractionHandlers({
    preview,
    panRef: refs.panRef,
    zoomRef: refs.zoomRef,
    layerInteractionRef: refs.layerInteractionRef,
    dragRefs,
    clampPan,
    pointerInPanUnits,
    zoomedCamera,
    moveLiveCamera,
  });

  const { handleWheel, handleTouchMove } = handlers;
  const fitHexesRef = useRef(fitHexes);
  fitHexesRef.current = fitHexes;
  const { layerInteractionRef, panRef, viewBoxRef, zoomRef } = refs;
  const refitRef = useRef<() => void>(() => undefined);
  const { controlInsets, fitInsets, insetsForFit, measureControls } =
    useMapControlInsets(preview, fitHexes.length > 0, insetOptions, refitRef);

  const fittedCamera = useCallback(
    (isometricRotationStep: MapIsometricRotationStep, reset = false) => {
      const rect = viewportRect();
      if (!rect) return null;
      return fitBoardCamera(
        {
          hexes: fitHexesRef.current,
          board: !phone && framing !== 'standard' ? hexes : undefined,
          layers: {
            projectionMode: layerInteractionRef.current.projectionMode,
            tabletop: layerInteractionRef.current.tabletop,
            isometricRotationStep,
          },
          viewBox: viewBoxRef.current,
          viewport: rect,
          phone,
          around,
          insets: insetsForFit(rect),
          aiming: !!insetOptions.fitActivation && framing !== 'focus',
        },
        // Only a hexagon is turned to suit the units: a rectangle lies level.
        framing === 'adaptive' &&
          (size.halfWidth !== undefined || (manualHeading && !reset))
          ? 'fixed'
          : framing,
      );
    },
    [
      layerInteractionRef,
      viewBoxRef,
      viewportRect,
      framing,
      hexes,
      phone,
      around,
      insetsForFit,
      insetOptions.fitActivation,
      manualHeading,
      size,
    ],
  );

  // The default camera fits the units once: on mount, or when units (or a
  // laid-out viewport) first arrive. A layout effect, so the fit commits in
  // the same pre-paint pass that measures the viewport and the whole board
  // never paints first. Unit moves never re-fit, and neither does a new map
  // (a change of size) on the same mount: it keeps the current camera. A
  // viewport or control resize, projection change or new order re-fits a
  // default camera, so a
  // rotated phone or resized window doesn't keep a framing made for another
  // size (units under the overlays); once the user moves the camera, it's
  // theirs.
  const fittedOnceRef = useRef(false);
  const lastFocus = useRef<string | null>(null);
  const defaultFitRef = useRef<IDefaultCameraFit | null>(null);
  // applyFit and resetView read these when called. A function renewed with
  // them keeps its whole render alive, and through it every one before.
  const fitInputs = useRef({ defaultFrameKey, fitInsets, fittedCamera });
  fitInputs.current = { defaultFrameKey, fitInsets, fittedCamera };
  const applyFit = useCallback(
    (
      target: CameraTarget,
      rect: { width: number; height: number },
      rotation: MapIsometricRotationStep,
    ) => {
      defaultFitRef.current = {
        camera: target,
        key: fitInputs.current.defaultFrameKey,
        insets: fitInputs.current.fitInsets(),
        projectionMode: layerInteractionRef.current.projectionMode,
        rotation,
        width: rect.width,
        height: rect.height,
      };
      setCamera(target);
    },
    [setCamera, layerInteractionRef],
  );
  // A camera the player moved turns about its subject. An untouched fit reframes.
  const headingTurn = useHeadingPivot(
    hexes,
    refs,
    easeRafRef,
    setCamera,
    viewportRect,
  );
  const reframe = useCallback(() => {
    const rect = viewportRect();
    const fit = fittedCamera(isometricRotationStep);
    if (!fit || !rect) return;
    if (lastFocus.current !== focusId && easeRafRef.current !== null) {
      cancelAnimationFrame(easeRafRef.current);
      easeRafRef.current = null;
    }
    lastFocus.current = focusId;
    fittedOnceRef.current = true;
    if (fit.rotation !== isometricRotationStep) fitHeading(fit.rotation);
    applyFit(fit.target, rect, fit.rotation);
  }, [
    viewportRect,
    fittedCamera,
    isometricRotationStep,
    focusId,
    easeRafRef,
    fitHeading,
    applyFit,
  ]);
  // The controls changed size under a camera that is still the default: fit
  // it now, so that the draw with the new sizes already has it. Whatever else
  // changed at the same time is for the effect below to decide.
  refitRef.current = () => {
    const fit = defaultFitRef.current;
    if (
      fit &&
      fit.insets !== fitInsets() &&
      lastFocus.current === focusId &&
      fit.key === defaultFrameKey &&
      fit.projectionMode === projectionMode &&
      fit.rotation === isometricRotationStep &&
      panRef.current === fit.camera.pan &&
      zoomRef.current === fit.camera.zoom
    )
      reframe();
  };
  useLayoutEffect(() => {
    const keepCamera = headingTurn(projectionMode, isometricRotationStep);
    // Tapping a named piece or a roster entry is an explicit framing request.
    // A camera change is independent of selection and of the route draft.
    const focusChanged = lastFocus.current !== focusId;
    if (!focusChanged && fittedOnceRef.current) {
      const fit = defaultFitRef.current;
      if (!fit) {
        keepCamera();
        return;
      }
      if (
        fit.key === defaultFrameKey &&
        fit.insets === fitInsets() &&
        fit.projectionMode === projectionMode &&
        fit.rotation === isometricRotationStep
      ) {
        if (
          !viewportSize ||
          (viewportSize.width === fit.width &&
            viewportSize.height === fit.height)
        )
          return;
        // Entering battle removes navigation in a layout pass. The live
        // rect may already be fitted while ResizeObserver still reports
        // the previous page size. A second commit would notify the parent
        // again before the observer can catch up.
        const live = viewportRect();
        if (live?.width === fit.width && live.height === fit.height) return;
      }
      if (
        panRef.current !== fit.camera.pan ||
        zoomRef.current !== fit.camera.zoom
      ) {
        defaultFitRef.current = null;
        keepCamera();
        return;
      }
    } else if (
      !focusChanged &&
      // A camera the user already moved stays where they put it.
      (panRef.current.x !== 0 ||
        panRef.current.y !== 0 ||
        zoomRef.current !== 1)
    ) {
      fittedOnceRef.current = true;
      keepCamera();
      return;
    }
    // The draw that brought these units often brought other controls too.
    measureControls();
    reframe();
  }, [
    focusId,
    fitInsets,
    defaultFrameKey,
    fitHexes,
    isometricRotationStep,
    projectionMode,
    viewportSize,
    viewportRect,
    measureControls,
    reframe,
    panRef,
    zoomRef,
    headingTurn,
  ]);

  // In the layout pass of the fit above, so the board reaches the first paint.
  // With nothing to measure (jsdom, a hidden tab) it takes the camera as it is.
  const [framed, setFramed] = useState(false);
  useLayoutEffect(() => setFramed(true), []);

  const resetView = useCallback(() => {
    const rect = viewportRect();
    const fit = fitInputs.current.fittedCamera(home, true);
    fitHeading(fit?.rotation ?? home);
    if (fit && rect) applyFit(fit.target, rect, fit.rotation);
    else setCamera({ pan: { x: 0, y: 0 }, zoom: 1 });
  }, [applyFit, fitHeading, home, setCamera, viewportRect]);

  // Audit 2026-06-09 G (W5.1a): React 17+ registers its synthetic
  // wheel/touch listeners as PASSIVE at the root, so calling
  // `preventDefault()` inside an `onWheel`/`onTouchMove` JSX prop is
  // a no-op — the page scrolled along with every map zoom / touch
  // pan. Bind non-passive NATIVE listeners on the SVG instead (the
  // JSX props for these two events were removed from HexMapDisplay).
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

  const transformedViewBox = useMemo(() => {
    return transformedViewBoxForCamera({ pan, viewBox, zoom });
  }, [viewBox, zoom, pan]);
  const { easeFrom, overscan } = preview;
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
  // `onInteractionReady` callback in GameplayLayout) see a stable
  // identity across renders. Without this, every render produced a
  // fresh object, which caused the parent's `setMapInteraction` effect
  // to fire on every render — an infinite loop that hung the
  // gameplay smoke test and cancelled CI at the 20-min ceiling.
  // Plain pan and zoom keep the action/handler entries' identities (see the
  // latest-value refs above); handleWheel and handleTouchMove change with the
  // gesture preview.
  const controls = useMemo<MapInteractionState>(
    () => ({
      svgRef,
      cameraLayerRef,
      viewportSizerRef,
      viewportSize,
      controlInsets,
      transformedViewBox,
      renderedViewBox,
      overscan,
      viewBox,
      zoom,
      pan,
      easeFrom,
      setZoom,
      setPan,
      ...layerInteraction,
      panBy,
      zoomTo,
      zoomBy,
      centerOn,
      resetView,
      ...handlers,
    }),
    [
      cameraLayerRef,
      viewportSizerRef,
      viewportSize,
      controlInsets,
      transformedViewBox,
      renderedViewBox,
      overscan,
      viewBox,
      zoom,
      pan,
      easeFrom,
      setZoom,
      setPan,
      layerInteraction,
      panBy,
      zoomTo,
      zoomBy,
      centerOn,
      resetView,
      handlers,
    ],
  );
  // A refreshed terrain lookup changes the drawing, even when the camera
  // is unchanged. Only publish the controls to the parent. Camera actions
  // use the current surface through layerInteractionRef.
  useEffect(
    () => onInteractionReady?.(controls),
    [onInteractionReady, controls],
  );
  return useMemo(
    () => ({ ...controls, tabletop, framed }),
    [controls, tabletop, framed],
  );
}
