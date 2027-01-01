import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';

import {
  cameraViewBox,
  IDENTITY_SCREEN_TRANSFORM,
  overscanCoversViewport,
  screenTransformBetweenViewBoxes,
  type CameraPoint,
  type CameraState,
  type ScreenTransform,
  type ViewBox,
} from './useMapInteraction.camera';

/** A client rect: the parts of `DOMRect` the camera math reads. */
export interface ViewportRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Quiet time after the last wheel tick before the zoom is committed. */
export const WHEEL_COMMIT_DELAY_MS = 150;

/**
 * Board drawn past each viewport edge, so a gesture can move the layer
 * this far before an edge would show blank. Clipped at the svg box: with
 * `overflow: visible` (or any overflow-clip-margin, even 60 px) Chrome
 * split the layer into ~60 overlap layers once the board was panned
 * off-centre and a drag frame went from ~6 to ~33 ms; a 400 px overscan
 * did the same in 2 of 5 samples, 150 px in none.
 */
export const MAP_OVERSCAN_PX = 150;

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Camera gestures (drag, touch pan, pinch, wheel zoom) without a board
 * repaint per frame (2.7.2 F0 pan stall).
 *
 * Changing the svg `viewBox` makes the browser lay out, paint and
 * raster the whole board (~12.9k elements on a 547-hex map): 177 ms a
 * frame on an RTX 3070 with React taken out entirely. Moving an HTML
 * wrapper that sits on its own compositor layer costs ~3.5 ms a frame
 * on the same board, because the GPU only re-composites the board it
 * already rasterised.
 *
 * So during a gesture the handlers move the LIVE camera (`panRef`,
 * `zoomRef`) and `show()` draws it as a CSS transform on the wrapper:
 * the transform that turns the rendered viewBox into the live one.
 * `commit()` at gesture end writes the live camera to React state;
 * the layout effect below then finds rendered == live and clears the
 * transform in the same frame the new viewBox paints. A gesture that
 * would move past the overscan commits early (one repaint) instead of
 * showing a blank edge. A commit that far out, as of an ease to a distant
 * unit, leaves the old picture until that repaint.
 */
export interface MapGesturePreview {
  /** The wrapper `<div>` around the svg; the transform goes here. */
  readonly cameraLayerRef: RefObject<HTMLDivElement | null>;
  /**
   * An empty in-flow svg inside the wrapper, laid out exactly like the
   * board svg was before overscan (so auto-height map containers keep
   * their height). Its box is the viewport the camera maths uses.
   */
  readonly viewportSizerRef: RefObject<SVGSVGElement | null>;
  /**
   * Draw the live camera (after a handler moved `panRef`/`zoomRef`).
   * Returns true when the move passed the overscan and was committed.
   */
  readonly show: () => boolean;
  /**
   * Write the live camera to React state (gesture end, or any camera
   * action): cancels a pending `commitSoon` and redraws the preview
   * first, so the board is right even when the state doesn't change. A
   * camera beyond the overscan waits for the render, which it always causes.
   */
  readonly commit: () => void;
  /** `commit()` once no further call arrives for WHEEL_COMMIT_DELAY_MS. */
  readonly commitSoon: () => void;
  /** Drop a pending `commitSoon` (the next commit takes the camera along). */
  readonly cancelPendingCommit: () => void;
  /** The viewport's client rect as laid out, without the preview transform. */
  readonly viewportRect: () => ViewportRect | null;
  /** Laid-out viewport size; null until measured (and always in jsdom). */
  readonly viewportSize: ViewportSize | null;
  /** Takes the size the viewport has now, ahead of its observer. */
  readonly measureViewport: () => void;
  /** Runs with each new viewport size, so its draw can include the rest. */
  readonly onViewportRef: MutableRefObject<(() => void) | null>;
  /** The committed camera an ease to a hex left from; null when at rest. */
  readonly easeFrom: CameraState | null;
  /** Overscan in px: MAP_OVERSCAN_PX once the viewport is measured, else 0. */
  readonly overscan: number;
}

export function useMapGesturePreview({
  pan,
  zoom,
  viewBox,
  panRef,
  zoomRef,
  viewBoxRef,
  easeRafRef,
  setPan,
  setZoom,
}: {
  readonly easeRafRef: MutableRefObject<number | null>;
  readonly pan: CameraPoint;
  readonly zoom: number;
  readonly viewBox: ViewBox;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly viewBoxRef: MutableRefObject<ViewBox>;
  readonly setPan: Dispatch<SetStateAction<CameraPoint>>;
  readonly setZoom: Dispatch<SetStateAction<number>>;
}): MapGesturePreview {
  const cameraLayerRef = useRef<HTMLDivElement>(null);
  const viewportSizerRef = useRef<SVGSVGElement>(null);
  const renderedRef = useRef<CameraState>({ pan, zoom, viewBox });
  const appliedRef = useRef<ScreenTransform>(IDENTITY_SCREEN_TRANSFORM);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [viewportSize, setViewportSize] = useState<ViewportSize | null>(null);
  const sizeRef = useRef(viewportSize);
  const onViewportRef = useRef<(() => void) | null>(null);
  const [easeFrom, setEaseFrom] = useState<CameraState | null>(null);
  const overscan = viewportSize ? MAP_OVERSCAN_PX : 0;
  const overscanRef = useRef(overscan);
  overscanRef.current = overscan;

  // The sizer sits at the wrapper's top-left, so its client rect includes
  // the preview transform, which scales about that point.
  const viewportRect = useCallback((): ViewportRect | null => {
    const sizer = viewportSizerRef.current;
    if (!sizer) return null;
    const rect = sizer.getBoundingClientRect();
    const { x, y, scale } = appliedRef.current;
    if (x === 0 && y === 0 && scale === 1) return rect;
    // Layouts come in steps of 1/64 px. The scale loses the last digits, and
    // a camera fitted to such a size would not be the one from before.
    const exact = (px: number) => Math.round(px * 64) / 64;
    return {
      left: exact(rect.left - x),
      top: exact(rect.top - y),
      width: exact(rect.width / scale),
      height: exact(rect.height / scale),
    };
  }, []);

  const cancelPendingCommit = useCallback(() => {
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, []);

  const writeState = useCallback(() => {
    cancelPendingCommit();
    setPan(panRef.current);
    setZoom(zoomRef.current);
    // An ease commits on every frame; keep the camera of its first one.
    const rendered = renderedRef.current;
    const easing = easeRafRef.current !== null;
    setEaseFrom((from) => (easing ? (from ?? rendered) : null));
  }, [cancelPendingCommit, easeRafRef, panRef, setPan, setZoom, zoomRef]);

  // Draws the live camera. One that leaves part of the viewport empty is
  // drawn and committed (returns true), drawn only, or left to the render.
  const apply = useCallback(
    (uncovered: 'commit' | 'draw' | 'wait'): boolean => {
      const layer = cameraLayerRef.current;
      const rect = viewportRect();
      if (!layer || !rect) return false;
      const live: CameraState = {
        pan: panRef.current,
        zoom: zoomRef.current,
        viewBox: viewBoxRef.current,
      };
      const next =
        screenTransformBetweenViewBoxes(
          cameraViewBox(renderedRef.current),
          cameraViewBox(live),
          rect,
        ) ?? IDENTITY_SCREEN_TRANSFORM;
      const margin = overscanRef.current;
      const isCovered =
        margin === 0 || overscanCoversViewport(next, rect, margin);
      if (!isCovered && uncovered === 'wait') return false;
      const isIdentity =
        Math.abs(next.x) < 0.01 &&
        Math.abs(next.y) < 0.01 &&
        Math.abs(next.scale - 1) < 1e-6;
      appliedRef.current = isIdentity ? IDENTITY_SCREEN_TRANSFORM : next;
      layer.style.transform = isIdentity
        ? ''
        : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
      // Own compositor layer only while a preview is drawn: at rest it would
      // cost the board and the controls over it LCD text antialiasing.
      layer.style.willChange = isIdentity ? '' : 'transform';
      if (isCovered || uncovered !== 'commit') return false;
      writeState();
      return true;
    },
    [panRef, viewBoxRef, viewportRect, writeState, zoomRef],
  );

  const show = useCallback(() => apply('commit'), [apply]);

  const commit = useCallback(() => {
    // If the state write changes nothing React skips the render and the
    // layout effect below, so draw the live camera here first.
    apply('wait');
    writeState();
  }, [apply, writeState]);

  const commitSoon = useCallback(() => {
    cancelPendingCommit();
    commitTimerRef.current = setTimeout(commit, WHEEL_COMMIT_DELAY_MS);
  }, [cancelPendingCommit, commit]);

  // Runs before paint, so a committed viewBox and the cleared transform
  // reach the screen in the same frame (no jump back and forth). With no
  // transform drawn and the live camera already committed there is
  // nothing to redraw (mount, and most commits), so skip the layout read.
  useLayoutEffect(() => {
    renderedRef.current = { pan, zoom, viewBox };
    if (
      appliedRef.current === IDENTITY_SCREEN_TRANSFORM &&
      panRef.current === pan &&
      zoomRef.current === zoom
    ) {
      return;
    }
    apply('draw');
  }, [pan, zoom, viewBox, apply, panRef, zoomRef]);

  const takeViewportSize = useCallback((box: ViewportSize) => {
    const next =
      box.width > 0 && box.height > 0
        ? { width: box.width, height: box.height }
        : null;
    const held = sizeRef.current;
    if (held?.width === next?.width && held?.height === next?.height) return;
    sizeRef.current = next;
    setViewportSize(next);
  }, []);
  const measureViewport = useCallback(() => {
    const rect = viewportRect();
    if (rect && typeof ResizeObserver !== 'undefined') takeViewportSize(rect);
  }, [takeViewportSize, viewportRect]);

  useLayoutEffect(() => {
    const sizer = viewportSizerRef.current;
    if (!sizer || typeof ResizeObserver === 'undefined') return;
    // Measure now so the first paint already has the overscanned board;
    // the observer's first callback comes after paint and would repaint
    // the whole board once more on mount.
    takeViewportSize(sizer.getBoundingClientRect());
    const observer = new ResizeObserver((entries) => {
      const box = entries[entries.length - 1]?.contentRect;
      if (!box) return;
      takeViewportSize(box);
      onViewportRef.current?.();
    });
    observer.observe(sizer);
    return () => observer.disconnect();
  }, [takeViewportSize]);

  useEffect(() => cancelPendingCommit, [cancelPendingCommit]);

  return useMemo(
    () => ({
      cameraLayerRef,
      viewportSizerRef,
      show,
      commit,
      commitSoon,
      cancelPendingCommit,
      viewportRect,
      viewportSize,
      measureViewport,
      onViewportRef,
      easeFrom,
      overscan,
    }),
    [
      show,
      commit,
      commitSoon,
      cancelPendingCommit,
      viewportRect,
      viewportSize,
      measureViewport,
      easeFrom,
      overscan,
    ],
  );
}
