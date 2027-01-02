import React, { useMemo, useRef } from 'react';
/**
 * Minimap - the full tactical map in small, with unit dots and the live
 * camera viewport rectangle.
 *
 * Per spec (add-minimap-and-camera-controls / tactical-map-interface):
 * - A small translucent screen-in-screen top-left beside the left rail, clear
 *   of the rails and the centred round/phase band (`compactInsetPlacement`),
 *   with no text at rest
 * - Board-shaped frame; it yields when even the smallest readable locator
 *   does not fit
 * - Dark steel backdrop, the board's real silhouette, subtle drop shadow
 * - Unit dots colored by side and sized by unitType, each with its name for a
 *   screen reader
 * - Camera viewport = bordered rectangle at the viewport's real aspect,
 *   updates live
 * - Yields (stays laid out, hidden) when it would sit on the camera toolbar
 * - Click centers camera; drag on the viewport rectangle pans
 * - Does NOT zoom
 * - `role="region"` with `aria-label`
 */

import type { IUnitToken } from '@/types/gameplay';

import { type IBoardSize, boardHexes } from '@/utils/gameplay/boardShape';

import { battleWindowClass } from '../compactBattle/BattleWindow';
import {
  getMapProjectionTransform,
  rotateMapPoint,
} from '../HexMapDisplay/projection';
import {
  useFlatProjection,
  useTabletopProjection,
} from '../HexMapDisplay/TabletopContext';
import { useBoardSize } from '../useBoardSize';
import {
  buildMinimapDots,
  MINIMAP_COLORS,
  MinimapBoard,
  MinimapDots,
} from './MinimapDots';
import {
  clipRectToFrame,
  minimapBoundsOf,
  minimapFrameSize,
  viewportRectOnMinimap,
  worldBoundsOf,
} from './minimapGeometry';
import {
  COMPACT_INSET_LEFT,
  COMPACT_INSET_MIN_WIDTH,
  COMPACT_INSET_TOP,
  compactInsetPlacement,
} from './minimapInset';
import {
  buildTabletopMinimapBoard,
  tabletopCenterTarget,
} from './minimapTabletop';
import { MinimapTabletopBoard } from './MinimapTabletopBoard';
import { useMinimapHostLayout } from './useMinimapHostLayout';
import { useMinimapInteractions } from './useMinimapInteractions';

export interface MinimapProps {
  /** Size of the map (the same one HexMapDisplay is given). */
  readonly size: IBoardSize;
  /** Live list of unit tokens. */
  readonly tokens: readonly IUnitToken[];
  /**
   * Current main-camera state. Zoom and pan drive the viewport
   * rectangle. The world-bounding-box is derived from `size` via
   * `worldBoundsOf`.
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

export function Minimap({
  size: givenSize,
  tokens,
  camera,
  onCenterAt,
  onDragPan,
  visible = true,
}: MinimapProps): React.ReactElement | null {
  const containerRef = useRef<HTMLDivElement>(null);
  const layout = useMinimapHostLayout(containerRef, visible);
  const host = layout.host;
  const viewportAspect = host ? host.width / host.height : undefined;
  const size = useBoardSize(givenSize);
  const flat = useFlatProjection();
  const flatStep = flat?.rotationStep ?? 0;
  const cameraBounds = useMemo(
    () => worldBoundsOf(size, flat ? 'flat' : 'raised'),
    [size, flat],
  );
  // Under the tabletop camera the locator works in the shared projection's
  // screen-aligned world space, the space the camera pan already uses.
  const projection = useTabletopProjection();
  const hexes = useMemo(() => boardHexes(size), [size]);
  const tabletopBoard = useMemo(
    () => (projection ? buildTabletopMinimapBoard(projection, hexes) : null),
    [projection, hexes],
  );
  const flatBounds = useMemo(
    () => minimapBoundsOf(size, flatStep),
    [size, flatStep],
  );
  const bounds = tabletopBoard?.bounds ?? flatBounds;
  const inset = useMemo(
    () => compactInsetPlacement(bounds, host),
    [bounds, host],
  );
  // Too little room yields like the toolbar case: laid out at the smallest
  // readable size, invisible and inert, back as soon as the host grows.
  const yielded = layout.yielded || !inset;
  const frame = useMemo(
    () => inset?.frame ?? minimapFrameSize(bounds, COMPACT_INSET_MIN_WIDTH),
    [inset, bounds],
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
    () => buildMinimapDots(tokens, bounds, frame, (projection ?? flat)?.screen),
    [tokens, bounds, frame, projection, flat],
  );
  const resolveCenter = useMemo(
    () =>
      projection
        ? (point: { readonly x: number; readonly y: number }) =>
            tabletopCenterTarget(projection, hexes, point)
        : flatStep
          ? (point: { readonly x: number; readonly y: number }) =>
              rotateMapPoint(point, -flatStep)
          : undefined,
    [projection, hexes, flatStep],
  );

  const { svgRef, events } = useMinimapInteractions({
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
      className={`${battleWindowClass} absolute overflow-hidden ${
        yielded ? 'pointer-events-none invisible' : ''
      }`}
      style={{
        top: inset?.top ?? COMPACT_INSET_TOP,
        left: inset?.left ?? COMPACT_INSET_LEFT,
      }}
      data-testid="minimap"
      data-map-label-inset
      data-minimap-variant="compact"
      data-minimap-below-phase={inset?.belowPhase ? 'true' : undefined}
      data-minimap-yielded={yielded ? 'true' : undefined}
      role="region"
      aria-hidden={yielded ? 'true' : undefined}
      aria-label="Tactical map overview. Tap or drag to pan the main camera."
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        width={frame.width}
        height={frame.height}
        className="focus-visible:outline-tactical-text-strong block cursor-pointer touch-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2"
        {...events}
        tabIndex={yielded ? -1 : 0}
        aria-label="Pan the map with the arrow keys"
        role="group"
        data-testid="minimap-svg"
      >
        {tabletopBoard ? (
          <MinimapTabletopBoard
            board={tabletopBoard}
            hexCount={hexes.length}
            frame={frame}
          />
        ) : (
          <MinimapBoard
            hexes={hexes}
            bounds={bounds}
            frame={frame}
            turn={getMapProjectionTransform('topDown', flatStep)}
          />
        )}
        <MinimapDots dots={dots} />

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
    </div>
  );
}
