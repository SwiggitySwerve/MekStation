/**
 * Anchor-slot geometry for tabletop tags: the slot order, each slot's rect
 * around a model box, viewport containment and the leader back to the model.
 */
import {
  DEFAULT_LABEL_MODEL_BOUNDS,
  LABEL_HEADROOM_PX,
  LABEL_VIEWPORT_INSET_PX,
} from './labelMetrics';
import { liftClear, rectsOverlap } from './labelReserve';
import {
  LabelDetail,
  LabelSlot,
  type ILabelLayoutItem,
  type ILabelModelBounds,
  type ILabelPlacement,
  type ILabelPoint,
  type ILabelRect,
} from './labelTypes';

const SIDE_GAP = 4;

export const SLOT_ORDER: readonly LabelSlot[] = [
  LabelSlot.Above,
  LabelSlot.AboveRight,
  LabelSlot.AboveLeft,
  LabelSlot.Right,
  LabelSlot.Left,
  LabelSlot.AboveHigh,
  LabelSlot.Below,
];

/** Head slots: no leader needed. A normal plate only takes these. */
export const HEAD_SLOTS: readonly LabelSlot[] = [
  LabelSlot.Above,
  LabelSlot.AboveRight,
  LabelSlot.AboveLeft,
];
const LEADERLESS = new Set<LabelSlot>(HEAD_SLOTS);

export function isHeadSlot(slot: LabelSlot): boolean {
  return LEADERLESS.has(slot);
}

/** Model box in CSS px around the anchor. */
export type IModelBox = ILabelModelBounds;

export function modelBox(
  bounds: ILabelModelBounds | undefined,
  scale: number,
): IModelBox {
  const m = bounds ?? DEFAULT_LABEL_MODEL_BOUNDS;
  return {
    halfWidth: m.halfWidth * scale,
    top: m.top * scale,
    bottom: m.bottom * scale,
  };
}

export function slotRect(
  slot: LabelSlot,
  width: number,
  height: number,
  model: IModelBox,
  wellCentre: number,
): ILabelRect {
  const aboveY = model.top - LABEL_HEADROOM_PX - height;
  switch (slot) {
    case LabelSlot.Above:
      return { x: -width / 2, y: aboveY, width, height };
    case LabelSlot.AboveRight:
      // Well stays over the head; the name runs right.
      return { x: -wellCentre, y: aboveY, width, height };
    case LabelSlot.AboveLeft:
      return { x: -width + wellCentre, y: aboveY, width, height };
    case LabelSlot.Right:
      return { x: model.halfWidth + SIDE_GAP, y: model.top, width, height };
    case LabelSlot.Left:
      return {
        x: -model.halfWidth - SIDE_GAP - width,
        y: model.top,
        width,
        height,
      };
    case LabelSlot.AboveHigh:
      return { x: -width / 2, y: aboveY - height - SIDE_GAP, width, height };
    case LabelSlot.Below:
      return { x: -width / 2, y: model.bottom + SIDE_GAP, width, height };
  }
}

export function offsetRect(rect: ILabelRect, by: ILabelPoint): ILabelRect {
  return { ...rect, x: rect.x + by.x, y: rect.y + by.y };
}

/** A centred plate can clip while the next head slot touches the firing
 * rail. Slide it just inside the viewport and clear nearby facing arrows. */
export function fitHeadSlot(
  head: ILabelRect,
  cover: ILabelRect,
  viewport: ILabelRect,
  reserved: ReadonlyMap<string, ILabelRect>,
): { slot: LabelSlot; rect: ILabelRect } | null {
  const left = viewport.x + LABEL_VIEWPORT_INSET_PX;
  const right = viewport.x + viewport.width - LABEL_VIEWPORT_INSET_PX;
  const dx = Math.max(
    left - cover.x,
    Math.min(0, right - cover.x - cover.width),
  );
  const rect = liftClear(
    { ...head, x: head.x + dx },
    Array.from(reserved.values()),
  );
  if (!rect) return null;
  return {
    rect,
    slot: rect.y === head.y ? LabelSlot.Above : LabelSlot.AboveHigh,
  };
}

/** Keep the arrow small but reserve a full tap beside the unit, level
 * with its base. The usual side slots start at the top of the silhouette. */
export function foldedHeading(
  item: ILabelLayoutItem,
  model: IModelBox,
  chip: number,
  clear: (rect: ILabelRect) => boolean,
): ILabelPlacement | null {
  const size = 44;
  for (const slot of [LabelSlot.Right, LabelSlot.Left]) {
    const side = slotRect(slot, size, size, model, size / 2);
    const rect = offsetRect({ ...side, y: -size / 2 }, item.anchor);
    if (clear(rect))
      return {
        id: item.id,
        detail: LabelDetail.Arrow,
        slot,
        rect,
        wellSize: chip,
        plate: null,
        leader: null,
        overlapped: false,
        focusChip: true,
      };
  }
  return null;
}

/** Supply a converted inset if both rectangles are in map coordinates. */
export function rectInside(
  rect: ILabelRect,
  viewport: ILabelRect,
  inset = LABEL_VIEWPORT_INSET_PX,
): boolean {
  return (
    rect.x >= viewport.x + inset &&
    rect.y >= viewport.y + inset &&
    rect.x + rect.width <= viewport.x + viewport.width - inset &&
    rect.y + rect.height <= viewport.y + viewport.height - inset
  );
}

export function rectsIntersect(a: ILabelRect, b: ILabelRect): boolean {
  return rectsOverlap(a, b, 0);
}

export function leaderFor(
  slot: LabelSlot,
  rect: ILabelRect,
  anchor: ILabelPoint,
  model: IModelBox,
): ILabelPlacement['leader'] {
  if (isHeadSlot(slot)) return null;
  // End at the near edge of the silhouette. A label below a unit must
  // never draw a line through the base to reach its head.
  if (slot === LabelSlot.Left || slot === LabelSlot.Right) {
    const side = slot === LabelSlot.Right ? 1 : -1;
    const y = rect.y + rect.height / 2;
    const x = side > 0 ? rect.x : rect.x + rect.width;
    return { from: { x, y }, to: { x: anchor.x + side * model.halfWidth, y } };
  }
  const to = {
    x: anchor.x,
    y: anchor.y + (slot === LabelSlot.Below ? model.bottom : model.top),
  };
  const x = Math.min(Math.max(to.x, rect.x), rect.x + rect.width);
  const y = Math.min(Math.max(to.y, rect.y), rect.y + rect.height);
  if (Math.hypot(x - to.x, y - to.y) < 2) return null;
  return { from: { x, y }, to };
}

/** Run the connector between columns of movement prices. For distant
 * labels start at the heading well, then try both sides of it. Search in
 * plate coordinates so fractional screen positions never skip a corner.
 * `mayReach` only skips lanes that some obstacle is known to close. */
export function verticalLeader(
  rect: ILabelRect,
  anchor: ILabelPoint,
  model: IModelBox,
  obstacles: readonly ILabelRect[],
  refine = false,
  mayReach: (x: number, edge: number, below: boolean) => boolean = () => true,
): ILabelPlacement['leader'] {
  const below = rect.y > anchor.y;
  const edge = below ? rect.y : rect.y + rect.height;
  const right = rect.width - SIDE_GAP;
  const side = rect.x + rect.width / 2 >= anchor.x ? 1 : -1;
  const start =
    Math.abs(edge - anchor.y) > rect.height * 2
      ? rect.height / 2
      : Math.max(SIDE_GAP, Math.min(right, anchor.x - rect.x));
  for (let step = 0; step < rect.width; step += refine ? 1 : 2) {
    for (const offset of [start + side * step, start - side * step]) {
      if (offset < SIDE_GAP || offset > right) continue;
      const x = rect.x + offset;
      if (!mayReach(x, edge, below)) continue;
      const from = { x, y: edge };
      const dx = x - anchor.x;
      const y = anchor.y + (below ? model.bottom : model.top);
      const straight = Math.abs(dx) <= model.halfWidth;
      const to = straight
        ? { x, y }
        : { x: anchor.x + Math.sign(dx) * model.halfWidth, y: anchor.y };
      const leader = { from, bends: straight ? [] : [{ x, y: to.y }], to };
      if (!leaderMeets(leader, obstacles)) return leader;
      if (!refine || straight) continue;
      // When a control covers the centre, connect at the visible rim.
      const rim = { from, bends: [{ x, y }], to: { x: to.x, y } };
      if (!leaderMeets(rim, obstacles)) return rim;
    }
  }
  return null;
}

/** Include bends. A short straight distance can hide a detour around another unit. */
export function leaderLength({
  from,
  bends,
  to,
}: NonNullable<ILabelPlacement['leader']>): number {
  let last = from;
  let length = 0;
  for (const point of [...(bends ?? []), to]) {
    length += Math.hypot(point.x - last.x, point.y - last.y);
    last = point;
  }
  return length;
}

/** Reserve each leg separately so the empty inside of a bend stays free. */
export function leaderSpans({
  from,
  bends,
  to,
}: NonNullable<ILabelPlacement['leader']>): ILabelRect[] {
  // The outlined live connector is 3.5px wide. Plain lines keep their
  // original centre-line collision test.
  const pad = bends ? 2 : 0;
  const span = (a: ILabelPoint, b: ILabelPoint) => ({
    x: Math.min(a.x, b.x) - pad,
    y: Math.min(a.y, b.y) - pad,
    width: Math.abs(a.x - b.x) + pad * 2,
    height: Math.abs(a.y - b.y) + pad * 2,
  });
  const points = [from, ...(bends ?? []), to];
  return points.slice(1).map((point, i) => span(points[i], point));
}

export function leaderMeets(
  leader: NonNullable<ILabelPlacement['leader']>,
  rects: readonly ILabelRect[],
): boolean {
  return leaderSpans(leader).some((span) =>
    rects.some((r) => rectsIntersect(span, r)),
  );
}
