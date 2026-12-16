/**
 * Rect rules the tag layout reserves around tags: the overlap test, the
 * chosen-target marker footprint and the bounded lift over cost chips.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { ILabelRect } from './labelTypes';

const MARGIN = 1;

export function rectsOverlap(a: ILabelRect, b: ILabelRect): boolean {
  return (
    a.x < b.x + b.width + MARGIN &&
    b.x < a.x + a.width + MARGIN &&
    a.y < b.y + b.height + MARGIN &&
    b.y < a.y + a.height + MARGIN
  );
}

/** Clear CSS px between a lifted plate and the chip below it. */
export const LABEL_KEEPOUT_GAP_PX = 3;
/** Most a head plate lifts to clear a chip; beyond it, try other slots. */
export const LABEL_KEEPOUT_MAX_LIFT_PX = 36;

/** Chosen-target marker around a tag, CSS px (drawn by TabletopLabels). */
export const LABEL_TARGET_MARKER = {
  /** Gap between the tag and its corner brackets. */
  gap: 3,
  arm: 7,
  captionPx: 11,
  captionHeight: 15,
  captionWidth: 50,
  /** Gap between the bracket line and the "Target" tab above it. */
  captionGap: 1,
} as const;

/** Rect the chosen-target marker covers: brackets plus the centred tab. */
export function labelMarkerFootprint(rect: ILabelRect): ILabelRect {
  const m = LABEL_TARGET_MARKER;
  const top = rect.y - m.gap - m.captionHeight - m.captionGap;
  const left = Math.min(
    rect.x - m.gap,
    rect.x + rect.width / 2 - m.captionWidth / 2,
  );
  const right = Math.max(
    rect.x + rect.width + m.gap,
    rect.x + rect.width / 2 + m.captionWidth / 2,
  );
  return {
    x: left,
    y: top,
    width: right - left,
    height: rect.y + rect.height + m.gap - top,
  };
}

/** Raise `rect` until it sits just above every keep-out it meets. */
export function liftClear(
  rect: ILabelRect,
  keepouts: readonly ILabelRect[],
): ILabelRect | null {
  let lifted = rect;
  // Each step clears at least one more chip; a few steps cover a column.
  for (let step = 0; step < 4; step += 1) {
    const hits = keepouts.filter((k) => rectsOverlap(k, lifted));
    if (hits.length === 0) return lifted;
    const top = Math.min(...hits.map((k) => k.y));
    const y = top - LABEL_KEEPOUT_GAP_PX - lifted.height;
    if (rect.y - y > LABEL_KEEPOUT_MAX_LIFT_PX) return null;
    lifted = { ...lifted, y };
  }
  return null;
}
