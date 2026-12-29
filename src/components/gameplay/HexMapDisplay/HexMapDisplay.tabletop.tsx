import React, { useCallback, useMemo, useRef } from 'react';

import type { GameSide, IUnitToken } from '@/types/gameplay';

import type { ILabelRect } from '../tabletop/labelTypes';
import type { IBoardSurroundSceneryRequest } from './HexMapDisplay.boardSurroundTabletop';

import {
  showTipBadge,
  waypointBadge,
  waypointKeepouts,
} from '../overlays/waypointBadge';
import {
  WaypointLayer,
  type WaypointLayerProps,
} from '../overlays/WaypointLayer';
import {
  movementChipKeepouts,
  type ILabelMovementSource,
} from '../tabletop/labelKeepouts';
import {
  TabletopLabels,
  type ITabletopLabelsProps,
} from '../tabletop/TabletopLabels';
import {
  TabletopScenery,
  TabletopSceneryDefs,
} from '../tabletop/TabletopScenery';
import { TabletopTileDefs } from '../tabletop/TabletopTile';
import {
  backwardMarkKeepouts,
  type IMovementTrace,
} from '../turnSequence/movementTraceModel';
import {
  BoardSurroundLayer,
  type BoardSurroundLayerProps,
} from './HexMapDisplay.boardSurroundLayer';
import {
  MovementMarkBounds,
  TabletopWaypointContext,
  useCompactTabletop,
  useTabletopOccupied,
  useTabletopProjection,
  useTabletopScale,
  useTabletopVisibleRect,
} from './TabletopContext';
import {
  sameFitInsets,
  type ViewportFrame,
} from './useMapInteraction.fitInsets';

export function MapSurround(
  props: Pick<BoardSurroundLayerProps, 'hexes' | 'terrainLookup' | 'viewBox'>,
): React.ReactElement {
  const projection = useTabletopProjection();
  const draw = useCallback(
    (request: IBoardSurroundSceneryRequest) =>
      projection && <TabletopScenery {...request} projection={projection} />,
    [projection],
  );
  return (
    <BoardSurroundLayer {...props} tabletop={projection} renderScenery={draw} />
  );
}

export function TabletopDefs(): React.ReactElement | null {
  const projection = useTabletopProjection();
  return projection ? (
    <>
      <TabletopTileDefs />
      <TabletopSceneryDefs />
    </>
  ) : null;
}

export function MapHeadingPlates({
  viewerSide,
  children,
  renderUnderlay,
  tokens,
  moving,
  waypoints,
  traces,
  targetUnitId,
  movementLookup,
  controlInsets,
  publishFootprints,
}: {
  readonly viewerSide?: GameSide | null;
  readonly children?: React.ReactNode;
  readonly renderUnderlay?: ITabletopLabelsProps['renderUnderlay'];
  readonly tokens: readonly IUnitToken[];
  readonly moving: ReadonlyMap<string, unknown>;
  readonly controlInsets?: readonly ViewportFrame[];
  readonly waypoints?: WaypointLayerProps;
  readonly traces?: readonly IMovementTrace[];
  readonly targetUnitId?: string | null;
  /** The cells' projection frame; its cost chips are keep-outs when compact. */
  readonly movementLookup?: ReadonlyMap<string, ILabelMovementSource>;
  /** Children read the drawn plates outside shooting too (TabletopLabels). */
  readonly publishFootprints?: boolean;
}): React.ReactElement | null {
  const projection = useTabletopProjection();
  // Detail view draws long cost badges and keeps today's plate layout.
  const compact = useCompactTabletop();
  const occupied = useTabletopOccupied();
  const scale = useTabletopScale();
  const visibleRect = useTabletopVisibleRect();
  // A moving unit carries its own direction mark on the interpolated pose.
  const stationary = useMemo(
    () => (moving.size ? tokens.filter((t) => !moving.has(t.unitId)) : tokens),
    [tokens, moving],
  );
  const marks = React.useContext(MovementMarkBounds);
  const controls = useMemo(() => {
    if (!visibleRect || !controlInsets?.length) return [];
    // The fixed controls are relative to the viewport. Labels and movement
    // costs use screen pixels relative to the projected world origin.
    return controlInsets
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({
        ...r,
        x: r.x + visibleRect.x * scale,
        y: r.y + visibleRect.y * scale,
      }));
  }, [controlInsets, visibleRect, scale]);
  const windows = useMemo(() => controls.filter((r) => r.window), [controls]);
  // Use the same turn and leg prices for both the route total and unit names.
  const reserved = useMemo(() => {
    const route = waypointKeepouts(waypoints, projection, scale);
    const marks =
      traces && projection
        ? backwardMarkKeepouts(traces, projection, scale)
        : [];
    return route || marks.length
      ? [...(route ?? []), ...marks, ...controls]
      : controls;
  }, [waypoints, traces, projection, scale, controls]);
  const tip = useMemo(() => {
    const last = waypoints?.legs.at(-1);
    if (!last || !waypoints || !showTipBadge(waypoints)) return undefined;
    const chips =
      compact && movementLookup && projection
        ? movementChipKeepouts(
            [last.to.hex],
            movementLookup,
            projection.screen,
            scale,
            {
              rotationStep: projection.rotationStep,
              occupied,
              // This badge stays at 12px on screen, so zooming out can
              // carry it past the immediate neighbours of the route tip.
              protectTaps: true,
            },
          )
        : [];
    return waypointBadge(
      last,
      waypoints.routeTotal,
      projection,
      scale,
      visibleRect,
      [...reserved, ...chips],
    );
  }, [
    waypoints,
    projection,
    scale,
    visibleRect,
    compact,
    movementLookup,
    occupied,
    reserved,
  ]);
  // The screen around the map renders again after a camera change, with new
  // objects for the same route. Equal rectangles need no second layout.
  const lastKeepouts = useRef<readonly ILabelRect[]>([]);
  const overlayKeepouts = useMemo(() => {
    const next = [...reserved, ...marks, ...(tip ? [tip.rect] : [])];
    return sameFitInsets(lastKeepouts.current, next)
      ? lastKeepouts.current
      : next;
  }, [reserved, marks, tip]);
  lastKeepouts.current = overlayKeepouts;
  const foreground = (
    <TabletopWaypointContext.Provider value={tip}>
      {waypoints && <WaypointLayer {...waypoints} />}
      {children}
    </TabletopWaypointContext.Provider>
  );
  if (!projection)
    return (
      <>
        {renderUnderlay?.()}
        {foreground}
      </>
    );
  return (
    <TabletopLabels
      renderUnderlay={renderUnderlay}
      viewerSide={viewerSide}
      overlayKeepouts={overlayKeepouts}
      windows={windows}
      projection={projection}
      tokens={stationary}
      scale={scale}
      visibleRect={visibleRect}
      targetUnitId={targetUnitId}
      movementLookup={compact ? movementLookup : null}
      publishFootprints={publishFootprints}
    >
      {foreground}
    </TabletopLabels>
  );
}
