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
  layoutThresholdMarks,
  type IMovementBandSource,
  type IThresholdMarks,
} from '../turnSequence/thresholdMarks';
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

// The ground layer and heading plates are siblings, and both use the marks
// placed here for the same camera. A map told its bands up front places them
// in the render that brings them. Otherwise the ground layer hands them over,
// which costs a second render each time they change.
export const PublishMovementBands = createContext<
  ((source: IMovementBandSource | null) => void) | null
>(null);
export const PlacedMovementMarks = createContext<
  (IThresholdMarks & { readonly source: IMovementBandSource }) | null
>(null);
/** The screen rectangles the placed marks cover. */
export const MovementMarkBounds = createContext<readonly ILabelRect[]>([]);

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
const NO_BOUNDS: readonly ILabelRect[] = [];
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
/**
 * Committed visible viewport in svg world units; null until measured. During
 * an ease to a hex it stays the one the ease left from.
 */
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
  movementBands,
  movementTraces,
  children,
}: {
  readonly interaction: MapInteractionState;
  readonly compactTabletop?: boolean;
  readonly tokens: readonly IUnitToken[];
  readonly moving?: ReadonlyMap<string, unknown>;
  readonly movementBands?: IMovementBandSource['cells'];
  readonly movementTraces?: IMovementBandSource['traces'];
  readonly children: React.ReactNode;
}): React.ReactElement {
  const { tabletop, viewportSize, viewBox, zoom, pan, easeFrom } = interaction;
  const [handedOver, setHandedOver] =
    React.useState<IMovementBandSource | null>(null);
  const told = useMemo(
    () =>
      compactTabletop && movementBands?.length
        ? { cells: movementBands, traces: movementTraces }
        : null,
    [compactTabletop, movementBands, movementTraces],
  );
  const bands = told ?? handedOver;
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
  // Names and marks stay where they are on the board while the camera eases
  // to a hex, and look for their places once it arrives.
  const placedPan = easeFrom?.zoom === zoom ? easeFrom.pan : pan;
  const visible = useMemo(
    () =>
      tabletop
        ? tabletopVisibleRect({ pan: placedPan, viewBox, zoom, viewportSize })
        : null,
    [tabletop, placedPan, viewBox, zoom, viewportSize],
  );
  const marks = useMemo(
    () =>
      bands && tabletop
        ? {
            source: bands,
            ...layoutThresholdMarks(bands, {
              projection: tabletop,
              scale,
              occupied,
              viewport: visible,
            }),
          }
        : null,
    [bands, tabletop, scale, occupied, visible],
  );
  return (
    <TabletopProjectionContext.Provider value={tabletop ?? null}>
      <TabletopScaleContext.Provider value={scale}>
        <TabletopVisibleRectContext.Provider value={visible}>
          <TabletopOccupiedContext.Provider value={occupied}>
            <TabletopSpacingContext.Provider value={spacing}>
              <TabletopCompactContext.Provider value={compactTabletop}>
                <HexStackContext.Provider value={stack}>
                  <PublishMovementBands.Provider
                    value={
                      compactTabletop && !movementBands ? setHandedOver : null
                    }
                  >
                    <PlacedMovementMarks.Provider value={marks}>
                      <MovementMarkBounds.Provider
                        value={marks?.bounds ?? NO_BOUNDS}
                      >
                        {children}
                      </MovementMarkBounds.Provider>
                    </PlacedMovementMarks.Provider>
                  </PublishMovementBands.Provider>
                </HexStackContext.Provider>
              </TabletopCompactContext.Provider>
            </TabletopSpacingContext.Provider>
          </TabletopOccupiedContext.Provider>
        </TabletopVisibleRectContext.Provider>
      </TabletopScaleContext.Provider>
    </TabletopProjectionContext.Provider>
  );
}
