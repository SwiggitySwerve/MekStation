/**
 * What the Tabletop draws over its board, over the 3D picture: the same layers
 * in the camera of the 3D view. The pointer passes through to the ground.
 */
import React, { useImperativeHandle, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

import type { IBoard3D } from '../BattleView3D/boardGeometry';

import { OrbitProjectionContext } from '../HexMapDisplay/Overlays.tabletopAnchor';
import {
  MapCameraContext,
  TabletopFootprintsContext,
  TabletopScaleContext,
  TabletopVisibleRectContext,
  TabletopWaypointContext,
} from '../HexMapDisplay/TabletopContext';
import { orbitProjection, type IOrbitView } from './orbitProjection';

const STILL = { x: 0, y: 0 };

export function OrbitMarks({
  board,
  viewRef,
  initialView = null,
  children,
}: {
  readonly board: IBoard3D;
  /** Takes the camera of each frame in which it moved. */
  readonly viewRef?: React.Ref<(view: IOrbitView) => void>;
  readonly initialView?: IOrbitView | null;
  readonly children: React.ReactNode;
}): React.ReactElement | null {
  const [view, setView] = useState(initialView);
  // In the frame of the picture itself, or the marks would trail a turn.
  useImperativeHandle(
    viewRef,
    () => (next) => flushSync(() => setView(next)),
    [],
  );
  const projection = useMemo(
    () => view && orbitProjection(board, view),
    [board, view],
  );
  const camera = useMemo(
    () => ({ zoom: view?.scale ?? 1, pan: STILL }),
    [view?.scale],
  );
  if (!view) return null;
  return (
    <OrbitProjectionContext.Provider value={projection}>
      <MapCameraContext.Provider value={camera}>
        <TabletopScaleContext.Provider value={view.scale}>
          <TabletopVisibleRectContext.Provider value={null}>
            <TabletopFootprintsContext.Provider value={null}>
              <TabletopWaypointContext.Provider value={undefined}>
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden"
                  data-testid="battle-view-3d-marks"
                >
                  <g transform={`scale(${view.scale})`}>{children}</g>
                </svg>
              </TabletopWaypointContext.Provider>
            </TabletopFootprintsContext.Provider>
          </TabletopVisibleRectContext.Provider>
        </TabletopScaleContext.Provider>
      </MapCameraContext.Provider>
    </OrbitProjectionContext.Provider>
  );
}
