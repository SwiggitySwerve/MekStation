import type { IMovementBandCell } from '@/lib/battle-session/planning/movementBands';

import { HEX_SIZE } from '@/constants/hexMap';

import type { ITabletopOverlayProjection } from '../HexMapDisplay/Overlays.tabletopAnchor';
import type { ILabelRect } from '../tabletop/labelTypes';

import { projectMapPoint } from '../HexMapDisplay/projection';
import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import {
  placeThresholdMarks,
  type IMarkView,
  type IMovementBandMark,
} from './movementBandMarks';
import { cameraWorldSize, type IScreenSizeBounds } from './movementTraceModel';

const MARK_FONT = 11;
const MARK_FONT_BOUNDS: IScreenSizeBounds = {
  min: 11,
  max: 13,
  maxWorld: HEX_SIZE * 0.8,
};

export const fmt = (n: number): number => Math.round(n * 1000) / 1000;

/** What the movement bands draw, whatever the camera shows of it. */
export interface IMovementBandSource {
  readonly cells: readonly IMovementBandCell[];
  readonly traces: IMarkView['traces'];
}

export interface IThresholdMarks {
  readonly marks: readonly (IMovementBandMark & {
    readonly rect: ILabelRect & { readonly rx: number };
  })[];
  /** What the marks cover, in screen pixels from the projected origin. */
  readonly bounds: readonly ILabelRect[];
  readonly font: number;
  readonly stroke: number;
}

/**
 * The +N marks at one camera, and the screen rectangles they cover. The bands
 * draw the marks and the unit names keep off the rectangles.
 */
export function layoutThresholdMarks(
  { cells, traces }: IMovementBandSource,
  {
    projection,
    scale,
    occupied,
    viewport,
  }: Pick<IMarkView, 'scale' | 'occupied' | 'viewport'> & {
    readonly projection: ITabletopOverlayProjection | null;
  },
): IThresholdMarks {
  const font = cameraWorldSize(MARK_FONT, scale, MARK_FONT_BOUNDS);
  const stroke = fmt(font * 0.1);
  const markSize = (evasion: number) => ({
    width: font * (0.62 * ('+' + evasion).length + 0.7),
    height: font * 1.1,
  });
  const marks = placeThresholdMarks(cells, {
    center: projection?.center ?? hexToPixel,
    scale,
    occupied,
    markSize,
    traces,
    viewport,
    ...(projection
      ? { rotationStep: projection.rotationStep, flat: projection.flat }
      : {}),
  }).map(({ at, key, evasion }) => {
    // Round once for both the SVG and the screen-space keepout.
    const { width, height } = markSize(evasion);
    return {
      key,
      evasion,
      at: { x: fmt(at.x), y: fmt(at.y) },
      rect: {
        x: fmt(-width / 2),
        y: fmt(-height / 2),
        width: fmt(width),
        height: fmt(height),
        rx: fmt(height / 2),
      },
    };
  });
  // Includes the keyline and a small clear margin.
  const inset = (stroke * scale) / 2 + 2;
  const bounds =
    projection && !projection.flat
      ? marks.map(({ at, rect }) => {
          const xy = projectMapPoint(at, 'tabletop', projection.rotationStep);
          return {
            x: (xy.x + rect.x) * scale - inset,
            y: (xy.y + rect.y) * scale - inset,
            width: rect.width * scale + 2 * inset,
            height: rect.height * scale + 2 * inset,
          };
        })
      : [];
  return { marks, bounds, font, stroke };
}
