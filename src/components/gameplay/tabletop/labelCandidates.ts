import type { ILeaderLanes } from './labelRoute';

/**
 * Tag candidates for one unit, in fallback order (full name on a normal
 * plate, full on a compact plate, abbreviation, bare chip), and the keep-out
 * pass that prefers named slots clear of the movement cost chips.
 */
import {
  LABEL_PLATE_COMPACT,
  LABEL_PLATE_NORMAL,
  plateWidth,
} from './labelMetrics';
import { LABEL_KEEPOUT_GAP_PX, liftClear, rectsOverlap } from './labelReserve';
import { HEAD_SLOTS, isHeadSlot, SLOT_ORDER } from './labelSlots';
import {
  LabelDetail,
  type IAdjacentPrice,
  type ILabelLayoutItem,
  type ILabelPlacement,
  type ILabelPlateMetrics,
  type ILabelRect,
  LabelSlot,
  type LabelTextMeasure,
} from './labelTypes';

export interface ICandidate {
  readonly detail: LabelDetail;
  readonly width: number;
  readonly height: number;
  readonly wellSize: number;
  readonly plate: ILabelPlateMetrics | null;
  readonly slots: readonly LabelSlot[];
}

// A narrow plate on a shared movement map still needs a full-height tap area.
const TOUCH_PLATE = {
  ...LABEL_PLATE_COMPACT,
  height: LABEL_PLATE_NORMAL.height,
  wellInset: (LABEL_PLATE_NORMAL.height - LABEL_PLATE_COMPACT.wellPx) / 2,
};

export function isSecondaryLabel(item: ILabelLayoutItem): boolean {
  return item.priority > 2 && !item.focused && !item.marked;
}

export function candidatesFor(
  item: ILabelLayoutItem,
  chip: number,
  measureText: LabelTextMeasure | null,
): ICandidate[] {
  const candidates: ICandidate[] = [];
  const compact =
    item.interactive && item.protectCosts ? TOUCH_PLATE : LABEL_PLATE_COMPACT;
  const named = (
    detail: LabelDetail,
    text: string,
    plate: ILabelPlateMetrics,
  ): ICandidate => ({
    detail,
    width: plateWidth(text, plate, measureText),
    height: plate.height,
    wellSize: plate.wellPx,
    plate,
    slots: plate === LABEL_PLATE_NORMAL ? HEAD_SLOTS : SLOT_ORDER,
  });
  if (item.namesAllowed && item.fullText.length > 0) {
    candidates.push(named(LabelDetail.Full, item.fullText, LABEL_PLATE_NORMAL));
    candidates.push(named(LabelDetail.Full, item.fullText, compact));
    if (
      !isSecondaryLabel(item) &&
      item.shortText.length > 0 &&
      item.shortText !== item.fullText
    ) {
      candidates.push(named(LabelDetail.Short, item.shortText, compact));
    }
  }
  candidates.push({
    detail: LabelDetail.Arrow,
    width: chip,
    height: chip,
    wellSize: chip,
    plate: null,
    slots: SLOT_ORDER,
  });
  return candidates;
}

// Search nearest first. The finer pass runs only when a narrow lane or a
// clipped edge leaves no connected placement on the ordinary grid.
const step = LABEL_PLATE_COMPACT.height / 2;
const offsets = (rows: number, resolution = 1) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 18 * resolution + 1 }, (_, column) => ({
      column,
      dx: (column / resolution - 9) * step,
      dy: (row * step) / resolution,
    })),
  )
    .flat()
    .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));

// Keep focus buttons within easy reach of their own piece. Passive
// names can follow a free lane all the way to the range perimeter.
const nearbyOffsets = offsets(11, 2);
const perimeterOffsets = offsets(21);
const fineOffsets = offsets(81, 4);

/**
 * Keep-out pass for names: each named candidate first takes a slot that
 * clears every keep-out as is, then a head slot lifted just above the chips
 * it meets (bounded). Null when no named slot clears them.
 */
export function preferredNamedPlacement(
  candidates: readonly ICandidate[],
  rectFor: (candidate: ICandidate, slot: LabelSlot) => ILabelRect,
  clear: (rect: ILabelRect, detail: LabelDetail) => boolean,
  keepouts: readonly ILabelRect[],
  place: (
    candidate: ICandidate,
    slot: LabelSlot,
    rect: ILabelRect,
    refine?: boolean,
  ) => ILabelPlacement,
  searchFurther = false,
  nearbyNames = false,
  routed?: (candidate: ICandidate) => ILabelPlacement | null,
  /** One control or notice hides the whole piece: no line can reach it. */
  hidden = false,
  lanes?: ILeaderLanes,
): ILabelPlacement | null {
  const connected = (tag: ILabelPlacement) => hidden || tag.leader !== null;
  for (const candidate of candidates) {
    if (candidate.detail === LabelDetail.Arrow) {
      if (!nearbyNames) continue;
      // A bare arrow has no focus button, so a tappable name first takes
      // any clear plate its connector can still reach.
      for (const named of candidates) {
        const tag = named.plate === TOUCH_PLATE ? routed?.(named) : null;
        if (tag) return tag;
      }
    }
    for (const slot of candidate.slots) {
      const rect = rectFor(candidate, slot);
      if (!clear(rect, candidate.detail)) continue;
      const tag = place(candidate, slot, rect);
      if (!nearbyNames || isHeadSlot(slot) || connected(tag)) return tag;
    }
    for (const slot of candidate.slots) {
      if (!isHeadSlot(slot)) continue;
      const rect = liftClear(rectFor(candidate, slot), keepouts);
      if (rect && clear(rect, candidate.detail)) {
        if (!nearbyNames) return place(candidate, slot, rect);
        const lifted = place(candidate, LabelSlot.AboveHigh, rect);
        if (connected(lifted)) return lifted;
      }
    }
    if (nearbyNames && candidate.plate !== LABEL_PLATE_NORMAL) {
      // Try the gaps just off the centre line before abbreviating.
      const above = rectFor(candidate, LabelSlot.Above);
      const below = rectFor(candidate, LabelSlot.Below);
      // The near edge can sit beside a piece even when the centre of
      // the plate would be closer stacked underneath a neighbour's name.
      let best: ILabelPlacement | null = null;
      let distance = Infinity;
      const initial =
        candidate.plate === TOUCH_PLATE ? nearbyOffsets : perimeterOffsets;
      for (const search of [initial, fineOffsets]) {
        // How far a connector gets from each column, asked once per column.
        // Most columns are closed, and that rules out a plate at any height.
        const reach: number[] = [];
        for (const { column, dx, dy } of search) {
          const gap = best
            ? Math.hypot(Math.max(0, Math.abs(dx) - candidate.width / 2), dy)
            : 0;
          if (gap >= distance) continue;
          for (const slot of [LabelSlot.Below, LabelSlot.AboveHigh]) {
            const lower = slot === LabelSlot.Below;
            const start = lower ? below : above;
            const x = start.x + dx;
            const y = start.y + (lower ? dy : -dy);
            if (lanes && !hidden) {
              const end = (reach[2 * column + (lower ? 0 : 1)] ??=
                lanes.farthest(x, x + start.width, lower));
              if (lower ? y > end : y + start.height < end) continue;
            }
            const rect = { ...start, x, y };
            if (!clear(rect, candidate.detail)) continue;
            const tag = place(candidate, slot, rect, search === fineOffsets);
            if (!connected(tag)) continue;
            best = tag;
            distance = Math.hypot(
              Math.max(0, Math.abs(dx) - candidate.width / 2),
              dy,
            );
            break;
          }
        }
        if (best) return best;
      }
    }
  }
  if (searchFurther && !nearbyNames) {
    // Search outward from the shoulders, head and feet. Keep the name
    // on the nearest clear side without sacrificing a movement target.
    for (const candidate of candidates) {
      if (!candidate.plate || candidate.plate === LABEL_PLATE_NORMAL) continue;
      let best: ILabelPlacement | null = null;
      let distance = Infinity;
      for (const slot of [
        LabelSlot.Right,
        LabelSlot.Left,
        LabelSlot.AboveHigh,
        LabelSlot.Below,
      ]) {
        const start = rectFor(candidate, slot);
        const rect = clearLane(start, slot, keepouts);
        const travel = Math.abs(rect.x - start.x) + Math.abs(rect.y - start.y);
        if (travel < distance && clear(rect, candidate.detail)) {
          best = place(candidate, slot, rect);
          distance = travel;
        }
      }
      if (best) return best;
    }
  }
  return null;
}

/** Every step passes at least one obstacle, always in the same direction. */
function clearLane(
  start: ILabelRect,
  slot: LabelSlot,
  keepouts: readonly ILabelRect[],
): ILabelRect {
  const horizontal = slot === LabelSlot.Left || slot === LabelSlot.Right;
  const forward = slot === LabelSlot.Right || slot === LabelSlot.Below;
  const axis = horizontal ? 'x' : 'y';
  const size = horizontal ? 'width' : 'height';
  let rect = start;
  for (let step = 0; step < keepouts.length; step++) {
    const hit = keepouts.find((other) => rectsOverlap(rect, other));
    if (!hit) break;
    const edge = forward
      ? hit[axis] + hit[size] + LABEL_KEEPOUT_GAP_PX
      : hit[axis] - rect[size] - LABEL_KEEPOUT_GAP_PX;
    rect = { ...rect, [axis]: edge };
  }
  return rect;
}

/**
 * A solid ring of costs can push an acting name to the edge of the range.
 * Try ordinary slots again, yielding only neighbouring prices. Keep the
 * widest clear part of the plate as the focus button so taps on destination
 * centres still reach the board underneath it.
 */
export function besideMover(
  adjacent: readonly IAdjacentPrice[],
  keepouts: readonly ILabelRect[],
  candidates: readonly ICandidate[],
  rectFor: (candidate: ICandidate, slot: LabelSlot) => ILabelRect,
  fits: (rect: ILabelRect, detail: LabelDetail) => boolean,
  place: (
    candidate: ICandidate,
    slot: LabelSlot,
    rect: ILabelRect,
  ) => ILabelPlacement,
): ILabelPlacement | null {
  const local = new Set(adjacent.flatMap(({ price, tap }) => [price, tap]));
  const fixed = keepouts.filter((rect) => !local.has(rect));
  const centres = adjacent
    .map(({ tap }) => {
      // Keep at least six pixels on either side of a destination centre.
      const inset = Math.max(0, tap.width / 2 - 6);
      return { ...tap, x: tap.x + inset, width: tap.width - inset * 2 };
    })
    .sort((a, b) => a.x - b.x);
  let best: ILabelPlacement | null = null;
  for (const candidate of candidates) {
    if (candidate.detail !== LabelDetail.Full) continue;
    for (const slot of candidate.slots) {
      const rect = rectFor(candidate, slot);
      if (
        !fits(rect, candidate.detail) ||
        fixed.some((r) => rectsOverlap(r, rect))
      )
        continue;
      const replacedPrices = new Set(
        adjacent
          .filter(({ price }) => rectsOverlap(price, rect))
          .map(({ key }) => key),
      );
      if (
        best?.replacedPrices &&
        replacedPrices.size >= best.replacedPrices.size
      )
        continue;
      const taps = centres.filter((tap) => rectsOverlap(tap, rect));
      let left = rect.x;
      let focusArea = { x: 0, width: 0 };
      for (const tap of [...taps, { x: rect.x + rect.width, width: 0 }]) {
        if (tap.x - left > focusArea.width)
          focusArea = { x: left - rect.x, width: tap.x - left };
        left = Math.max(left, tap.x + tap.width);
      }
      if (focusArea.width < 24) continue;
      best = { ...place(candidate, slot, rect), focusArea, replacedPrices };
    }
  }
  return best;
}
