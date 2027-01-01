/**
 * Which hexes the map draws: those the board svg can show.
 *
 * The svg clips at its own box, which already reaches `MAP_OVERSCAN_PX` past
 * the viewport, and every camera commit sets its viewBox. Choosing the hexes
 * from that viewBox, in the same render, leaves no gap: during a gesture only
 * the drawn picture moves, and a move past the overscan commits first.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject,
} from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { MapInteractionState } from './useMapInteraction';

import { TABLETOP_PLINTH_DEPTH } from '../tabletop/TabletopTile.model';
import { parseViewBox } from './HexMapDisplay.boardSurround';
import {
  cameraHexCenter,
  type CameraLayerProjection,
} from './useMapInteraction.focusPlacement';

/**
 * How far a hex may draw from the middle of its top, in world units, without
 * its wall. 41 is the most that faces, scenery and badges were measured at.
 */
export const HEX_REACH = HEX_SIZE * 1.5;

/**
 * A board of radius 17; only the great rectangles are larger. Up to this size all hexes are drawn: with some left
 * out, choosing a unit was faster, but a pan on a slow phone froze for longer
 * in the frame that draws the next ones. At 1,527 hexes choosing took half as
 * long and the pan still froze for somewhat longer.
 */
const ALWAYS_WHOLE = 919;

/** Where a hex draws, in the projected units of the viewBox. */
interface IHexPlace {
  readonly hex: IHexCoordinate;
  readonly key: string;
  readonly x: number;
  /** The middle of its top. High ground is drawn above its own hex. */
  readonly top: number;
  /** Down to the foot of the board, which no wall goes below. */
  readonly foot: number;
}

function placesOf(
  hexes: readonly IHexCoordinate[],
  layers: CameraLayerProjection,
): readonly IHexPlace[] {
  const { tabletop } = layers;
  const floor = tabletop
    ? hexes.reduce((low, hex) => Math.min(low, tabletop.lift(hex)), 0)
    : 0;
  return hexes.map((hex) => {
    const { x, y } = cameraHexCenter(hex, layers);
    const wall = tabletop
      ? tabletop.lift(hex) - floor + TABLETOP_PLINTH_DEPTH
      : 0;
    return { hex, key: coordToKey(hex), x, top: y, foot: y + wall };
  });
}

const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * The hexes under the fingers on the map. A browser sends the rest of a touch
 * to the element it began on, so taking that hex away would end the pan.
 */
function useTouchedHexes(
  svgRef: RefObject<SVGSVGElement | null>,
): RefObject<ReadonlySet<string>> {
  const touched = useRef(NO_KEYS);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const read = (event: TouchEvent): void => {
      const keys = Array.from(event.touches, ({ target }) =>
        target instanceof Element
          ? target.closest('[data-hex]')?.getAttribute('data-hex')
          : null,
      );
      touched.current = new Set(keys.filter((key) => key != null));
    };
    const events = ['touchstart', 'touchend', 'touchcancel'] as const;
    for (const name of events)
      svg.addEventListener(name, read, { capture: true, passive: true });
    return () => {
      for (const name of events)
        svg.removeEventListener(name, read, { capture: true });
    };
  }, [svgRef]);
  return touched;
}

/**
 * The part of `hexes` to draw, in the same order, and the same array while it
 * has the same hexes. The hovered hex stays in it: an element that is gone
 * never tells that the pointer left it.
 */
export function useHexesInView(
  hexes: readonly IHexCoordinate[],
  interaction: MapInteractionState,
  hoveredHex: IHexCoordinate | null,
  whole: boolean,
): readonly IHexCoordinate[] {
  const {
    svgRef,
    overscan,
    renderedViewBox,
    projectionMode,
    isometricRotationStep,
    tabletop,
  } = interaction;
  const touched = useTouchedHexes(svgRef);
  // Without a measured viewport the svg can show more than its viewBox.
  const all = whole || overscan === 0 || hexes.length <= ALWAYS_WHOLE;
  const places = useMemo(
    () =>
      all
        ? null
        : placesOf(hexes, { projectionMode, isometricRotationStep, tabletop }),
    [all, hexes, projectionMode, isometricRotationStep, tabletop],
  );
  const hovered = hoveredHex && coordToKey(hoveredHex);
  const last = useRef(hexes);
  const next = useMemo(() => {
    if (!places) return hexes;
    const { x, y, width, height } = parseViewBox(renderedViewBox);
    return places
      .filter(
        (at) =>
          (at.x > x - HEX_REACH &&
            at.x < x + width + HEX_REACH &&
            at.foot > y - HEX_REACH &&
            at.top < y + height + HEX_REACH) ||
          at.key === hovered ||
          touched.current.has(at.key),
      )
      .map(({ hex }) => hex);
  }, [places, hexes, renderedViewBox, hovered, touched]);
  const same =
    next.length === last.current.length &&
    next.every((hex, i) => hex === last.current[i]);
  const shown = same ? last.current : next;
  useLayoutEffect(() => {
    last.current = shown;
  });
  return shown;
}
