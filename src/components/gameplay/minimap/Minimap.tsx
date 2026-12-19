/**
 * Minimap - top-right panel showing the full tactical map, unit dots,
 * and the live camera viewport rectangle.
 *
 * Per spec (add-minimap-and-camera-controls / tactical-map-interface):
 * - Compact layouts (`compact`): a small translucent screen-in-screen
 *   top-left beside the left rail, clear of the rails and the centred
 *   round/phase band (`compactInsetPlacement`), with no text at rest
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

import React, { useMemo, useRef, useState } from 'react';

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
  /**
   * Compact battle layout: a small translucent screen-in-screen anchored
   * top-left beside the left rail (`compactInsetPlacement`), with no text
   * at rest. Defaults false (the desktop top-right panel).
   */
  readonly compact?: boolean;
  /**
   * Compact only: measured width of the centred round/phase band, so the
   * inset drops below the phase line exactly when it would touch it.
   */
  readonly phaseBandWidth?: number;
}

export function Minimap({
  radius,
  tokens,
  camera,
  onCenterAt,
  onDragPan,
  visible = true,
  compact = false,
  phaseBandWidth,
}: MinimapProps): React.ReactElement | null {
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const layout = useMinimapHostLayout(containerRef, visible);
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
  const inset = useMemo(
    () =>
      compact ? compactInsetPlacement(bounds, host, phaseBandWidth) : null,
    [compact, bounds, host, phaseBandWidth],
  );
  // Too little room yields like the toolbar case: laid out at the smallest
  // readable size, invisible and inert, back as soon as the host grows.
  const yielded = layout.yielded || (compact ? !inset : fitSide === null);
  const frame = useMemo(
    () =>
      inset?.frame ??
      minimapFrameSize(
        bounds,
        compact ? COMPACT_INSET_MIN_WIDTH : (fitSide ?? MINIMAP_MIN_SIDE),
      ),
    [inset, bounds, compact, fitSide],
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
      className={`absolute overflow-hidden ${
        compact
          ? 'bg-tactical-surface/60 rounded-lg shadow-md shadow-black/30 backdrop-blur-sm'
          : 'border-tactical-border bg-tactical-surface/90 rounded-lg border p-1 shadow-lg shadow-black/40 backdrop-blur-sm lg:mr-[var(--tactical-tray-width,0px)]'
      } ${yielded ? 'pointer-events-none invisible' : ''}`}
      style={
        compact
          ? {
              top: inset?.top ?? COMPACT_INSET_TOP,
              left: inset?.left ?? COMPACT_INSET_LEFT,
            }
          : { top: MINIMAP_MARGIN, right: MINIMAP_MARGIN }
      }
      data-testid="minimap"
      data-map-label-inset={compact ? true : undefined}
      data-minimap-variant={compact ? 'compact' : 'panel'}
      data-minimap-below-phase={inset?.belowPhase ? 'true' : undefined}
      data-minimap-yielded={yielded ? 'true' : undefined}
      role="region"
      aria-hidden={yielded ? 'true' : undefined}
      aria-label={
        compact
          ? 'Tactical map overview. Tap or drag to pan the main camera.'
          : 'Tactical map overview. Click or drag to pan the main camera.'
      }
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        width={frame.width}
        height={frame.height}
        className="focus-visible:outline-tactical-primary block cursor-pointer touch-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2"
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
          <MinimapBoard radius={radius} bounds={bounds} frame={frame} />
        )}
        <MinimapDots
          dots={dots}
          onHoverUnit={compact ? undefined : setHoveredUnitId}
        />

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

      {/* Compact has no text at rest, and a tap's emulated hover would stick. */}
      {!compact && <MinimapTooltip dots={dots} hoveredUnitId={hoveredUnitId} />}
    </div>
  );
}

export { worldBoundsForRadius } from './minimapGeometry';
export type { IHexCoordinate };
