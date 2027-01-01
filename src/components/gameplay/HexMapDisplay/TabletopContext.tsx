/**
 * The map owns one projection. Zoom, the visible rect and occupancy have
 * separate subscriptions so a camera gesture doesn't rebuild all the terrain:
 * only the overhead tags read the visible rect, which changes with pan.
 */
import React, { createContext, useContext, useMemo } from 'react';

import type {
  IHexCoordinate,
  IUnitToken,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IWaypointBadge } from '../overlays/waypointBadge';
import type { ILabelRect } from '../tabletop/labelTypes';
import type { IBoardDirections } from './projection';
import type { ITabletopProjection } from './tabletopProjection';
import type { MapInteractionState } from './useMapInteraction';

import { TagFeedbackProvider } from '../tabletop/TagFeedback';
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
  isIsometricProjection,
  mapDirections,
  rotateMapPoint,
} from './projection';
import { hexToPixel } from './renderHelpers';
import {
  cameraViewBox,
  overscanViewBox,
  type ViewBox,
} from './useMapInteraction.camera';

// The ground layer and heading plates are siblings, and both use the marks
// placed here for the same camera, in the render that brings the bands.
export const PlacedMovementMarks = createContext<
  (IThresholdMarks & { readonly source: IMovementBandSource }) | null
>(null);
/** The screen rectangles the placed marks cover. */
export const MovementMarkBounds = createContext<readonly ILabelRect[]>([]);

/** The committed camera, for what is drawn on or over the map. The page that
 * holds the map does not follow it: that would draw the map twice. */
export const MapCameraContext = createContext<
  Pick<MapInteractionState, 'zoom' | 'pan'>
>({ zoom: 1, pan: { x: 0, y: 0 } });

export const TabletopProjectionContext =
  createContext<ITabletopProjection | null>(null);
/**
 * The flat view of a board that lies turned, null where nothing is turned. It
 * has no lift: a centre is the ground's. What stands upright on the board takes
 * `upright` at its own origin.
 */
export interface IFlatProjection {
  readonly flat: true;
  readonly rotationStep: MapIsometricRotationStep;
  readonly upright: string;
  readonly center: (hex: IHexCoordinate) => { x: number; y: number };
  readonly screen: (hex: IHexCoordinate) => { x: number; y: number };
}
const FlatProjectionContext = createContext<IFlatProjection | null>(null);
export const useFlatProjection = (): IFlatProjection | null =>
  useContext(FlatProjectionContext);
const flatProjection = (
  rotationStep: MapIsometricRotationStep,
): IFlatProjection => ({
  flat: true,
  rotationStep,
  upright: `rotate(${-60 * rotationStep})`,
  center: hexToPixel,
  screen: (hex) => rotateMapPoint(hexToPixel(hex), rotationStep),
});

/**
 * Stands its children upright at a ground point of a turned flat board. Inside,
 * nothing is turned a second time. Elsewhere the children are drawn as they are.
 */
export function FlatUpright({
  x,
  y,
  children,
}: {
  readonly x: number;
  readonly y: number;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const flat = useFlatProjection();
  if (!flat) return <>{children}</>;
  return (
    <g transform={`rotate(${-60 * flat.rotationStep} ${x} ${y})`}>
      <FlatProjectionContext.Provider value={null}>
        {children}
      </FlatProjectionContext.Provider>
    </g>
  );
}

/** The ground's axes for scenery that stands up out of it. */
export function useSceneryView(): IBoardDirections {
  const heading = useContext(IsometricHeading);
  const flatStep = useFlatProjection()?.rotationStep ?? 0;
  return useMemo(
    () =>
      heading === null
        ? mapDirections('topDown', flatStep)
        : mapDirections('isometric2d', heading),
    [heading, flatStep],
  );
}

/** The angle used by this SVG, including boards shown without battle controls. */
export const IsometricHeading = createContext<MapIsometricRotationStep | null>(
  null,
);
export const TabletopOccupiedContext = createContext<ReadonlySet<string>>(
  new Set(),
);
/** The level the chosen unit stands on. Apart from the cells: another unit
 * changes the number on every hex, but the rest of only those in its reach. */
export const ElevationOriginContext = createContext<number | undefined>(
  undefined,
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
  watching = false,
  tokens,
  moving,
  movementBands,
  movementTraces,
  children,
}: {
  readonly interaction: MapInteractionState;
  readonly compactTabletop?: boolean;
  readonly watching?: boolean;
  readonly tokens: readonly IUnitToken[];
  readonly moving?: ReadonlyMap<string, unknown>;
  readonly movementBands?: IMovementBandSource['cells'];
  readonly movementTraces?: IMovementBandSource['traces'];
  readonly children: React.ReactNode;
}): React.ReactElement {
  const { tabletop, viewportSize, viewBox, zoom, pan, easeFrom } = interaction;
  const heading = isIsometricProjection(interaction.projectionMode)
    ? interaction.isometricRotationStep
    : null;
  const flatStep =
    interaction.projectionMode === 'topDown'
      ? interaction.isometricRotationStep
      : 0;
  const flat = useMemo(
    () => (flatStep === 0 ? null : flatProjection(flatStep)),
    [flatStep],
  );
  const bands = useMemo(
    () =>
      compactTabletop && movementBands?.length
        ? { cells: movementBands, traces: movementTraces }
        : null,
    [compactTabletop, movementBands, movementTraces],
  );
  const stackKey = hexStackKey(tokens, moving);
  const stack = useMemo(() => {
    const stacks = hexStacks(stackKey);
    const places = hexPlaces(stacks);
    // A unit alone in its hex always stands on the centre. Only units
    // sharing a hex have offsets for their labels, effects and hit areas.
    const spacing = new Map(
      Array.from(places, ([unitId, { x }]) => [unitId, x] as const),
    );
    return { stacks, places, spacing };
  }, [stackKey]);
  const spacing = tabletop ? stack.spacing : EMPTY_SPACING;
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
    <MapCameraContext.Provider value={interaction}>
      <TabletopProjectionContext.Provider value={tabletop ?? null}>
        <FlatProjectionContext.Provider value={flat}>
          <TabletopScaleContext.Provider value={scale}>
            <TabletopVisibleRectContext.Provider value={visible}>
              <TabletopOccupiedContext.Provider value={occupied}>
                <TabletopSpacingContext.Provider value={spacing}>
                  <TabletopCompactContext.Provider value={compactTabletop}>
                    <HexStackContext.Provider value={stack}>
                      <PlacedMovementMarks.Provider value={marks}>
                        <MovementMarkBounds.Provider
                          value={marks?.bounds ?? NO_BOUNDS}
                        >
                          <TagFeedbackProvider enabled={!!tabletop && watching}>
                            <IsometricHeading.Provider value={heading}>
                              {children}
                            </IsometricHeading.Provider>
                          </TagFeedbackProvider>
                        </MovementMarkBounds.Provider>
                      </PlacedMovementMarks.Provider>
                    </HexStackContext.Provider>
                  </TabletopCompactContext.Provider>
                </TabletopSpacingContext.Provider>
              </TabletopOccupiedContext.Provider>
            </TabletopVisibleRectContext.Provider>
          </TabletopScaleContext.Provider>
        </FlatProjectionContext.Provider>
      </TabletopProjectionContext.Provider>
    </MapCameraContext.Provider>
  );
}
