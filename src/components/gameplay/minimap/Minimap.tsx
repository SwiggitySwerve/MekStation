/**
 * Minimap - top-right panel showing the full tactical map, unit dots,
 * and the live camera viewport rectangle.
 *
 * Per spec (add-minimap-and-camera-controls / tactical-map-interface):
 * - Board-shaped frame (longest side MINIMAP_SIZE), 12px top-right margin;
 *   on a narrow or short map area it shrinks to fit (`minimapFitSide`) and
 *   yields when even the smallest readable locator does not fit
 * - Dark steel backdrop, the board's real silhouette, subtle drop shadow
 * - Unit dots colored by side and sized by unitType
 * - Camera viewport = bordered rectangle at the viewport's real aspect,
 *   updates live
 * - Yields (stays laid out, hidden) when it would sit on the camera toolbar
 * - Click centers camera; drag on the viewport rectangle pans
 * - Hover on a dot shows the unit name tooltip
 * - Does NOT zoom
 * - `role="region"` with `aria-label`
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';

import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { generateHexesInRadius } from '../HexMapDisplay/renderHelpers';
import { useTabletopProjection } from '../HexMapDisplay/TabletopContext';
import {
  buildMinimapDots,
  MINIMAP_COLORS,
  MinimapBoard,
  MinimapDots,
  MinimapTooltip,
} from './MinimapDots';
import {
  clipRectToFrame,
  MINIMAP_MARGIN,
  MINIMAP_MIN_SIDE,
  minimapBoundsForRadius,
  minimapFitSide,
  minimapFrameSize,
  viewportRectOnMinimap,
  worldBoundsForRadius,
} from './minimapGeometry';
import {
  buildTabletopMinimapBoard,
  tabletopCenterTarget,
} from './minimapTabletop';
import { MinimapTabletopBoard } from './MinimapTabletopBoard';
import { useMinimapInteractions } from './useMinimapInteractions';

export interface MinimapProps {
  /** Hex radius of the map (same value fed to HexMapDisplay). */
  readonly radius: number;
  /** Live list of unit tokens. */
  readonly tokens: readonly IUnitToken[];
  /**
   * Current main-camera state. Zoom and pan drive the viewport
   * rectangle. The world-bounding-box is derived from `radius` via
   * `worldBoundsForRadius`.
   */
  readonly camera: {
    readonly zoom: number;
    readonly pan: { readonly x: number; readonly y: number };
  };
  /**
   * Callback - minimap click converted to a world-space target. The
   * host translates this into a `centerOn(hexCoord)` call.
   */
  readonly onCenterAt: (worldPoint: { x: number; y: number }) => void;
  /**
   * Callback - drag delta in world-space units. The host converts
   * this to a pan on the main camera.
   */
  readonly onDragPan: (worldDelta: { x: number; y: number }) => void;
  /** Optional: is the minimap currently visible. Defaults true. */
  readonly visible?: boolean;
}

/** The camera toolbar the minimap must never sit on (HexMapDisplay.controls). */
const CONTROLS_SELECTOR = '[data-testid="zoom-controls"]';
/** Clear px kept between the minimap and the toolbar. */
const TOOLBAR_GAP = 8;

interface IHostSize {
  readonly width: number;
  readonly height: number;
}

interface IMeasuredBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function boxesCollide(a: IMeasuredBox, b: IMeasuredBox, gap: number): boolean {
  return (
    a.left < b.right + gap &&
    b.left < a.right + gap &&
    a.top < b.bottom + gap &&
    b.top < a.bottom + gap
  );
}

function measured(box: DOMRect): boolean {
  return box.width > 0 && box.height > 0;
}

/**
 * Host measurements: the map area's size (its aspect is the one the main
 * map letterboxes into, and it bounds the minimap frame), and whether the
 * minimap's box would collide with the camera toolbar. The minimap stays
 * laid out while yielded, so its own box is always measurable, and it is
 * observed too, so a refit frame re-checks the toolbar. jsdom reports zero
 * boxes; unmeasured means "show" and "no host size".
 */
function useHostLayout(
  containerRef: React.RefObject<HTMLDivElement | null>,
  visible: boolean,
): { readonly yielded: boolean; readonly host?: IHostSize } {
  const [layout, setLayout] = useState<{
    yielded: boolean;
    host?: IHostSize;
  }>({ yielded: false });

  useEffect(() => {
    const el = containerRef.current;
    const host = el?.offsetParent ?? el?.parentElement;
    if (!el || !(host instanceof HTMLElement)) return;
    const controls = host.querySelector(CONTROLS_SELECTOR);
    const check = (): void => {
      const own = el.getBoundingClientRect();
      const toolbar = controls?.getBoundingClientRect();
      const yielded =
        !!toolbar &&
        measured(own) &&
        measured(toolbar) &&
        boxesCollide(own, toolbar, TOOLBAR_GAP);
      const w = host.clientWidth;
      const h = host.clientHeight;
      const size = w > 0 && h > 0 ? { width: w, height: h } : undefined;
      setLayout((prev) =>
        prev.yielded === yielded &&
        prev.host?.width === size?.width &&
        prev.host?.height === size?.height
          ? prev
          : { yielded, host: size },
      );
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    observer.observe(host);
    observer.observe(el);
    if (controls) observer.observe(controls);
    return () => observer.disconnect();
  }, [containerRef, visible]);

  return layout;
}

export function Minimap({
  radius,
  tokens,
  camera,
  onCenterAt,
  onDragPan,
  visible = true,
}: MinimapProps): React.ReactElement | null {
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const layout = useHostLayout(containerRef, visible);
  const host = layout.host;
  const viewportAspect = host ? host.width / host.height : undefined;
  const cameraBounds = useMemo(() => worldBoundsForRadius(radius), [radius]);
  // Under the tabletop camera the locator works in the shared projection's
  // screen-aligned world space, the space the camera pan already uses.
  const projection = useTabletopProjection();
  const hexes = useMemo(() => generateHexesInRadius(radius), [radius]);
  const tabletopBoard = useMemo(
    () => (projection ? buildTabletopMinimapBoard(projection, hexes) : null),
    [projection, hexes],
  );
  const flatBounds = useMemo(() => minimapBoundsForRadius(radius), [radius]);
  const bounds = tabletopBoard?.bounds ?? flatBounds;
  const fitSide = useMemo(() => minimapFitSide(bounds, host), [bounds, host]);
  // Too little room yields like the toolbar case: laid out at the smallest
  // readable size, invisible and inert, back as soon as the host grows.
  const yielded = layout.yielded || fitSide === null;
  const frame = useMemo(
    () => minimapFrameSize(bounds, fitSide ?? MINIMAP_MIN_SIDE),
    [bounds, fitSide],
  );

  const viewportRect = useMemo(
    () =>
      clipRectToFrame(
        viewportRectOnMinimap(
          {
            viewBox: cameraBounds,
            zoom: camera.zoom,
            pan: camera.pan,
            viewportAspect,
          },
          bounds,
          frame,
        ),
        frame,
      ),
    [bounds, cameraBounds, camera.zoom, camera.pan, frame, viewportAspect],
  );

  const dots = useMemo(
    () =>
      buildMinimapDots(
        tokens,
        bounds,
        frame,
        projection ? (hex) => projection.screen(hex) : undefined,
      ),
    [tokens, bounds, frame, projection],
  );
  const resolveCenter = useMemo(
    () =>
      projection
        ? (point: { readonly x: number; readonly y: number }) =>
            tabletopCenterTarget(projection, hexes, point)
        : undefined,
    [projection, hexes],
  );

  const { svgRef, handleMouseDown, handleMouseMove, handleMouseUp } =
    useMinimapInteractions({
      bounds,
      frame,
      viewportRect,
      onCenterAt,
      onDragPan,
      resolveCenter,
    });

  if (!visible) return null;

  return (
    <div
      // `invisible` (not unmount / display:none) when yielded: the element
      // stays in flow so the observer keeps measuring and restores the
      // minimap the moment it fits clear of the toolbar again.
      ref={containerRef}
      className={`border-tactical-border bg-tactical-surface/90 absolute overflow-hidden rounded-lg border p-1 shadow-lg shadow-black/40 backdrop-blur-sm lg:mr-[var(--tactical-tray-width,0px)] ${
        yielded ? 'pointer-events-none invisible' : ''
      }`}
      style={{ top: MINIMAP_MARGIN, right: MINIMAP_MARGIN }}
      data-testid="minimap"
      data-minimap-yielded={yielded ? 'true' : undefined}
      role="region"
      aria-hidden={yielded ? 'true' : undefined}
      aria-label="Tactical map overview. Click or drag to pan the main camera."
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        width={frame.width}
        height={frame.height}
        className="block cursor-pointer touch-none select-none"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        data-testid="minimap-svg"
      >
        {tabletopBoard ? (
          <MinimapTabletopBoard
            board={tabletopBoard}
            hexCount={hexes.length}
            frame={frame}
          />
        ) : (
          <MinimapBoard radius={radius} bounds={bounds} frame={frame} />
        )}
        <MinimapDots dots={dots} onHoverUnit={setHoveredUnitId} />

        <rect
          x={viewportRect.x}
          y={viewportRect.y}
          width={Math.max(2, viewportRect.width)}
          height={Math.max(2, viewportRect.height)}
          rx={1.5}
          fill={MINIMAP_COLORS.viewport}
          fillOpacity={0.08}
          stroke={MINIMAP_COLORS.viewport}
          strokeOpacity={0.9}
          strokeWidth={1.25}
          data-testid="minimap-viewport-rect"
          pointerEvents="none"
        />
      </svg>

      <MinimapTooltip dots={dots} hoveredUnitId={hoveredUnitId} />
    </div>
  );
}

export { worldBoundsForRadius } from './minimapGeometry';
export type { IHexCoordinate };
