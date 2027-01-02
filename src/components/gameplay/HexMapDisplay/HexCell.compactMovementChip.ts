/**
 * The one owner of the compact (tabletop player view) movement cost chip:
 * its label and its rect around the cell's upright anchor, in world units.
 * The reach badge draws from it and the tabletop tag layout keeps names off
 * it, so the two cannot drift.
 *
 * The chip keeps a readable on-screen size: its font holds 12 to 13 screen
 * pixels across camera zoom. When that size no longer fits inside the hex,
 * the cell shows no chip and the movement band outlines carry the range.
 */
import type {
  IMovementRangeHex,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  cameraWorldSize,
  type IScreenSizeBounds,
} from '../turnSequence/movementTraceModel';
import { movementCostCode } from './HexCell.movementOptionSummaries';
import { standsOnPoint, TABLETOP_DEPTH } from './projection';
import { tabletopFrontNeighbours } from './tabletopProjection';

const COMPACT_MOVEMENT_CHIP_HEIGHT = 14;
const MIN_WIDTH = 24;
const GLYPH_PX = 7;
const PAD_PX = 8;
// Preserve the existing chip and name reservations at every zoom. The text
// can fill more of the chip at phone scale without enlarging its footprint.
const CHIP_SCALE_BOUNDS: IScreenSizeBounds = {
  min: 1,
  max: 1.3,
  maxWorld: Number.POSITIVE_INFINITY,
};
/** Design font in world units at 1:1, and its on-screen pixel bounds. */
const COMPACT_MOVEMENT_CHIP_FONT = 12;
const FONT_BOUNDS: IScreenSizeBounds = {
  min: 12,
  max: 13,
  maxWorld: Number.POSITIVE_INFINITY,
};
/** Largest chip, in world units, that still leaves the hex readable. */
const FIT_WIDTH = HEX_SIZE * 1.5;
const FIT_HEIGHT = TABLETOP_DEPTH * HEX_HEIGHT * 0.6;

/** Occupancy is already filtered to positions the viewer knows about. */
export interface IChipView {
  readonly rotationStep: MapIsometricRotationStep;
  readonly occupied: ReadonlySet<string>;
  /** Screen pixels per world unit (TabletopScaleContext); 1 when absent. */
  readonly scale?: number;
}

export interface ICompactMovementChip {
  readonly label: string;
  readonly rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** Text baseline y (the badge's text is centred on x). */
  readonly textY: number;
  /** Font size in world units. */
  readonly fontSize: number;
}

export function compactMovementChip(
  movementInfo: Pick<IMovementRangeHex, 'hex' | 'mpCost' | 'movementType'>,
  x: number,
  y: number,
  view?: Partial<IChipView>,
): ICompactMovementChip | null {
  const label = movementCostCode(movementInfo);
  const scale = view?.scale ?? 1;
  const fontSize = cameraWorldSize(
    COMPACT_MOVEMENT_CHIP_FONT,
    scale,
    FONT_BOUNDS,
  );
  const k = cameraWorldSize(1, scale, CHIP_SCALE_BOUNDS);
  const width = k * Math.max(MIN_WIDTH, label.length * GLYPH_PX + PAD_PX);
  const height = k * COMPACT_MOVEMENT_CHIP_HEIGHT;
  if (width > FIT_WIDTH || height > FIT_HEIGHT) return null;
  // The next token's head can cover the middle of this tile. Put its cost
  // just inside the back edge and keep the whole hit area on the same hex.
  const step = view?.rotationStep;
  const { occupied } = view ?? {};
  const behindUnit =
    occupied?.size &&
    step !== undefined &&
    tabletopFrontNeighbours(movementInfo.hex, step).some((hex) =>
      occupied.has(coordToKey(hex)),
    );
  // Up to the far side or, in the far corner, as high as its width fits.
  const back =
    step !== undefined && standsOnPoint(step)
      ? HEX_SIZE - width / (2 * Math.sqrt(3))
      : HEX_HEIGHT / 2;
  const centerY = behindUnit
    ? y - (TABLETOP_DEPTH * 2 * back - height) / 2 + 2
    : y;
  return {
    label,
    rect: { x: x - width / 2, y: centerY - height / 2, width, height },
    textY: centerY + fontSize / 3,
    fontSize,
  };
}
