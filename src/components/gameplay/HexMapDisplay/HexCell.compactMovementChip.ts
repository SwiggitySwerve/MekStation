/**
 * The one owner of the compact (tabletop player view) movement cost chip:
 * its label and its rect around the cell's upright anchor, in world units.
 * The reach badge draws from it and the tabletop tag layout keeps names off
 * it, so the two cannot drift.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type {
  IMovementRangeHex,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_HEIGHT } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { movementCostCode } from './HexCell.movementOptionSummaries';
import { TABLETOP_DEPTH } from './projection';
import { tabletopFrontNeighbour } from './tabletopProjection';

export const COMPACT_MOVEMENT_CHIP_HEIGHT = 14;
const MIN_WIDTH = 24;
const GLYPH_PX = 7;
const PAD_PX = 8;

/** Occupancy is already filtered to positions the viewer knows about. */
export interface IChipView {
  readonly rotationStep: MapIsometricRotationStep;
  readonly occupied: ReadonlySet<string>;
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
}

export function compactMovementChip(
  movementInfo: Pick<IMovementRangeHex, 'hex' | 'mpCost' | 'movementType'>,
  x: number,
  y: number,
  view?: IChipView,
): ICompactMovementChip {
  const label = movementCostCode(movementInfo);
  const width = Math.max(MIN_WIDTH, label.length * GLYPH_PX + PAD_PX);
  const height = COMPACT_MOVEMENT_CHIP_HEIGHT;
  // The next token's head can cover the middle of this tile. Put its cost
  // just inside the back edge and keep the whole hit area on the same hex.
  const behindUnit =
    view?.occupied.size &&
    view.occupied.has(
      coordToKey(tabletopFrontNeighbour(movementInfo.hex, view.rotationStep)),
    );
  const centerY = behindUnit
    ? y - (TABLETOP_DEPTH * HEX_HEIGHT - height) / 2 + 2
    : y;
  return {
    label,
    rect: { x: x - width / 2, y: centerY - height / 2, width, height },
    textY: centerY + 3.5,
  };
}
