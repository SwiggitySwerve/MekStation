/**
 * The map owns one projection. Zoom, the visible rect and occupancy have
 * separate subscriptions so a camera gesture doesn't rebuild all the terrain:
 * only the overhead tags read the visible rect, which changes with pan.
 */
import React, { createContext, useContext, useMemo } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import { tabletopSpacing } from '@/components/gameplay/tabletop/tabletopSpacing';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IWaypointBadge } from '../overlays/waypointBadge';
import type { ILabelRect } from '../tabletop/labelTypes';
import type { ITabletopProjection } from './tabletopProjection';
import type { MapInteractionState } from './useMapInteraction';

import {
  type IHexPlace,
  type IHexStack,
  hexPlaces,
  hexStackKey,
  hexStacks,
} from './hexStack';
import {
  cameraViewBox,
  overscanViewBox,
  type ViewBox,
} from './useMapInteraction.camera';

// The ground layer and heading plates are siblings. Publish the bounds
// that were actually painted, scoped to this board and camera.
export const MovementMarkBounds = createContext<readonly ILabelRect[]>([]);
export const PublishMovementMarks = createContext<
  ((rects: readonly ILabelRect[]) => void) | null
>(null);

export const TabletopProjectionContext =
  createContext<ITabletopProjection | null>(null);
export const TabletopOccupiedContext = createContext<ReadonlySet<string>>(
  new Set(),
);
export const TabletopScaleContext = createContext(1);
/** Projected CSS pixels already occupied by the visible models, plates and HUD. */
export const TabletopFootprintsContext = createContext<{
  readonly viewport: ILabelRect | null;
  readonly occupied: readonly ILabelRect[];
} | null>(null);
/** The route price, unit plates and warning triangle share one placement. */
export const TabletopWaypointContext = createContext<
  IWaypointBadge | undefined
>(undefined);
const TabletopCompactContext = createContext(false);
export function useCompactTabletop(): boolean {
  return useContext(TabletopCompactContext);
}
const EMPTY_SPACING: ReadonlyMap<string, number> = new Map();
const TabletopSpacingContext = createContext(EMPTY_SPACING);
export function useTabletopSpacing(): ReadonlyMap<string, number> {
  return useContext(TabletopSpacingContext);
}
const HexStackContext = createContext<{
  readonly stacks: readonly IHexStack[];
  readonly places: ReadonlyMap<string, IHexPlace>;
}>({ stacks: [], places: new Map() });
/** Every hex that shows more than one unit. */
export function useHexStacks(): readonly IHexStack[] {
  return useContext(HexStackContext).stacks;
}
/** Where a unit stands in a shared hex; undefined when it stands alone. */
export function useHexPlaces(): ReadonlyMap<string, IHexPlace> {
  return useContext(HexStackContext).places;
}
/** Committed visible viewport in svg world units; null until measured. */
export const TabletopVisibleRectContext = createContext<ViewBox | null>(null);

export function useTabletopProjection(): ITabletopProjection | null {
  return useContext(TabletopProjectionContext);
}

export function useTabletopScale(): number {
  return useContext(TabletopScaleContext);
}

export function useTabletopVisibleRect(): ViewBox | null {
  return useContext(TabletopVisibleRectContext);
}

/**
 * The world rect the measured viewport shows: the camera viewBox widened by
 * the letterbox (xMidYMid meet). The overscan band is drawn but clipped, so
 * it is not visible and stays out.
 */
export function tabletopVisibleRect(
  interaction: Pick<
    MapInteractionState,
    'pan' | 'viewBox' | 'zoom' | 'viewportSize'
  >,
): ViewBox | null {
  const { pan, viewBox, zoom, viewportSize } = interaction;
  if (
    !viewportSize ||
    !(viewportSize.width > 0 && viewportSize.height > 0) ||
    !(viewBox.width > 0 && viewBox.height > 0 && zoom > 0)
  ) {
    return null;
  }
  return overscanViewBox(
    cameraViewBox({ pan, viewBox, zoom }),
    viewportSize,
    0,
  );
}

export function useTabletopOccupied(): ReadonlySet<string> {
  return useContext(TabletopOccupiedContext);
}

export function BoardProjectionProvider({
  interaction,
  compactTabletop = false,
  tokens,
  moving,
  children,
}: {
  readonly interaction: MapInteractionState;
  readonly compactTabletop?: boolean;
  readonly tokens: readonly IUnitToken[];
  readonly moving?: ReadonlyMap<string, unknown>;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const { tabletop, viewportSize, viewBox, zoom, pan } = interaction;
  const [marks, setMarks] = React.useState<readonly ILabelRect[]>([]);
  const stackKey = hexStackKey(tokens, moving);
  const stack = useMemo(() => {
    const stacks = hexStacks(stackKey);
    return { stacks, places: hexPlaces(stacks) };
  }, [stackKey]);
  const spacing = useMemo(
    () =>
      tabletop
        ? tabletopSpacing(tokens, tabletop, stack.places, moving)
        : EMPTY_SPACING,
    [tokens, tabletop, stack, moving],
  );
  // Avoid invalidating every hex on selection and targeting changes.
  const positions = tabletop
    ? viewerKnownTokenHexes(tokens).map(coordToKey).sort().join('|')
    : '';
  const occupied = useMemo(
    () => new Set(positions ? positions.split('|') : []),
    [positions],
  );
  const scale =
    viewportSize && viewportSize.width > 0 && viewportSize.height > 0
      ? Math.min(
          viewportSize.width / viewBox.width,
          viewportSize.height / viewBox.height,
        ) * zoom
      : 1;
  const visible = useMemo(
    () =>
      tabletop
        ? tabletopVisibleRect({ pan, viewBox, zoom, viewportSize })
        : null,
    [tabletop, pan, viewBox, zoom, viewportSize],
  );
  return (
    <TabletopProjectionContext.Provider value={tabletop ?? null}>
      <TabletopScaleContext.Provider value={scale}>
        <TabletopVisibleRectContext.Provider value={visible}>
          <TabletopOccupiedContext.Provider value={occupied}>
            <TabletopSpacingContext.Provider value={spacing}>
              <TabletopCompactContext.Provider value={compactTabletop}>
                <HexStackContext.Provider value={stack}>
                  <PublishMovementMarks.Provider
                    value={compactTabletop ? setMarks : null}
                  >
                    <MovementMarkBounds.Provider value={marks}>
                      {children}
                    </MovementMarkBounds.Provider>
                  </PublishMovementMarks.Provider>
                </HexStackContext.Provider>
              </TabletopCompactContext.Provider>
            </TabletopSpacingContext.Provider>
          </TabletopOccupiedContext.Provider>
        </TabletopVisibleRectContext.Provider>
      </TabletopScaleContext.Provider>
    </TabletopProjectionContext.Provider>
  );
}
