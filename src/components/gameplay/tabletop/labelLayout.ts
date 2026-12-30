/**
 * Pure placement for tabletop overhead tags, in screen CSS pixels.
 *
 * Every tag is screen-upright and counter-scaled, so its size is fixed in
 * CSS pixels while the board zooms. Items are placed in priority order
 * (selected, active, target, then stable order). Each tries its full name
 * on a normal plate (head slots only), then on a compact plate. Only priority
 * units try an abbreviation before falling back to a direction chip.
 * Take the first slot that covers no placed tag, no other unit's model and no other
 * unit's still-unplaced direction chip. Head slots sit `LABEL_HEADROOM_PX`
 * above the unit's own silhouette box (`model`), so no plate touches a head.
 * Names go before arrows: a live unit always gets its direction chip, even
 * when every slot is taken.
 *
 * With a `viewport` (the visible screen rect in the same px space), a slot
 * must lie wholly inside it, so a figure at the edge takes the next slot that
 * shows (a compact plate beside or below, then its chip) instead of a plate
 * clipped by the edge. A unit whose silhouette is wholly out of view gets no
 * tag at all: nothing is pinned to the edge for it.
 *
 * With `keepouts` (compact view: the movement cost chips near labelled
 * units), a named tag first tries every slot that also clears the chips,
 * then a head slot lifted just above the chip it would cover (at most
 * `LABEL_KEEPOUT_MAX_LIFT_PX`). When none fits, the plain pass above runs
 * unchanged for passive labels unless a control would hide the name.
 * The focused camera toggle also tries the
 * nearest opening past a group of movement choices before yielding to a
 * noninteractive direction chip. Drop leaders that would cross a chip.
 *
 * A `marked` item (the chosen target) also reserves its marker: brackets
 * around the tag and the "Target" tab above it. The reserve must show and
 * must not meet another tag, so the tab is never cut by the top edge or
 * drawn over a neighbour's plate.
 */

import type { IUnitToken } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';

import {
  besideMover,
  candidatesFor,
  isSecondaryLabel,
  preferredNamedPlacement,
  type ICandidate,
} from './labelCandidates';
import { chipSize } from './labelMetrics';
import {
  LABEL_KEEPOUT_GAP_PX,
  labelMarkerFootprint,
  rectsOverlap,
} from './labelReserve';
import { labelRoutes, leaderLanes, type ILabelRoutes } from './labelRoute';
import {
  verticalLeader,
  fitHeadSlot,
  foldedHeading,
  leaderFor,
  leaderLength,
  leaderMeets,
  leaderSpans,
  modelBox,
  offsetRect,
  rectInside,
  rectsIntersect,
  SLOT_ORDER,
  slotRect,
  type IModelBox,
} from './labelSlots';
import {
  LabelDetail,
  LabelSlot,
  type ILabelLayoutItem,
  type ILabelLayoutMetrics,
  type ILabelPlacement,
  type ILabelRect,
} from './labelTypes';

export {
  LABEL_KEEPOUT_GAP_PX,
  LABEL_KEEPOUT_MAX_LIFT_PX,
  LABEL_TARGET_MARKER,
  labelMarkerFootprint,
  rectsOverlap,
} from './labelReserve';
export {
  chipSize,
  DEFAULT_LABEL_MODEL_BOUNDS,
  LABEL_MIN_FONT_PX,
  LABEL_NAME_MIN_SCALE,
  LABEL_PLATE_COMPACT,
  LABEL_PLATE_NORMAL,
} from './labelMetrics';
export {
  LabelDetail,
  LabelSlot,
  type ILabelLayoutItem,
  type ILabelLayoutMetrics,
  type ILabelModelBounds,
  type ILabelPlacement,
  type ILabelPlateMetrics,
  type ILabelPoint,
  type ILabelRect,
  type LabelTextMeasure,
} from './labelTypes';

/** True when this token's tag carries the chosen-target marker. */
export function isChosenTarget(token: IUnitToken, id: string | null): boolean {
  return id !== null && token.unitId === id && !token.isDestroyed;
}

const SELECTED_PRIORITY = 0;

/** Lower places first: selected, active, primary then secondary target. */
export function tabletopLabelPriority(
  token: IUnitToken,
  focus?: string | null,
  active?: string | null,
): number {
  if (focus === token.unitId) return -1;
  if (token.isSelected) return SELECTED_PRIORITY;
  if (token.isDestroyed) return 5;
  if (token.isActiveUnit || token.unitId === active) return 1;
  if (token.isActiveTarget) return 2;
  if (token.isSecondaryTarget) return 3;
  return 4;
}

/**
 * Place every item's tag. Placements come back in paint order: lowest priority
 * first so selected, active and target tags paint on top. Foreground
 * annotations use the same measured silhouettes as the plates.
 */
export function layoutTabletopScene(
  items: readonly ILabelLayoutItem[],
  metrics: ILabelLayoutMetrics,
): {
  readonly placements: ILabelPlacement[];
  readonly modelRects: ReadonlyMap<string, ILabelRect>;
} {
  const chip = chipSize(metrics.scale);
  const viewport = metrics.viewport ?? null;
  const measureText = metrics.measureText ?? null;
  const shows = (rect: ILabelRect): boolean =>
    viewport === null || rectInside(rect, viewport);
  const models = new Map(
    items.map((item) => [item.id, modelBox(item.model, metrics.scale)]),
  );
  const ordered = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.priority - b.item.priority || a.index - b.index)
    .map(({ item }) => item);

  const modelRects = new Map<string, ILabelRect>();
  const reservedChips = new Map<string, ILabelRect>();
  /** First slot where this unit's bare chip shows (Above when none does). */
  const chipHome = (item: ILabelLayoutItem, model: IModelBox) => {
    const rectAt = (slot: LabelSlot): ILabelRect =>
      offsetRect(slotRect(slot, chip, chip, model, chip / 2), item.anchor);
    for (const slot of SLOT_ORDER) {
      const rect = rectAt(slot);
      if (shows(rect)) return { slot, rect };
    }
    return { slot: LabelSlot.Above, rect: rectAt(LabelSlot.Above) };
  };
  const inView = new Set<string>();
  for (const item of ordered) {
    const model = models.get(item.id)!;
    const box = {
      x: item.anchor.x - model.halfWidth,
      y: item.anchor.y + model.top,
      width: model.halfWidth * 2,
      height: model.bottom - model.top,
    };
    modelRects.set(item.id, box);
    // Panned wholly out of view: no tag, and none pinned to the edge.
    if (viewport !== null && !rectsIntersect(box, viewport)) continue;
    // A name without its miniature looks like a different unit.
    if (
      isSecondaryLabel(item) &&
      metrics.windows?.some((window) =>
        rectInside(
          {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            width: 0,
            height: 0,
          },
          window,
          0,
        ),
      )
    )
      continue;
    inView.add(item.id);
    reservedChips.set(item.id, chipHome(item, model).rect);
  }

  const keepouts = metrics.keepouts ?? [];
  const placed: ILabelPlacement[] = [];
  /** Rects placed tags cover, chosen-target marker included. */
  const occupied: ILabelRect[] = [];
  for (const item of ordered) {
    if (!inView.has(item.id)) continue;
    const model = models.get(item.id)!;
    reservedChips.delete(item.id);
    const footprint = (rect: ILabelRect): ILabelRect =>
      item.marked ? labelMarkerFootprint(rect) : rect;
    const otherModels = Array.from(modelRects.values()).filter(
      (box) => box !== modelRects.get(item.id),
    );
    const blocked = (rect: ILabelRect, detail: LabelDetail): boolean => {
      const covers = footprint(rect);
      if (occupied.some((o) => rectsOverlap(o, covers))) return true;
      if (otherModels.some((box) => rectsOverlap(box, rect))) return true;
      if (detail !== LabelDetail.Arrow) {
        for (const chipRect of Array.from(reservedChips.values())) {
          if (rectsOverlap(chipRect, rect)) return true;
        }
      }
      return false;
    };
    const fits = (rect: ILabelRect, detail: LabelDetail): boolean =>
      shows(footprint(rect)) && !blocked(rect, detail);
    const leaderObstacles = [...keepouts, ...occupied, ...otherModels];
    const lanes = leaderLanes(item.anchor, model, leaderObstacles);
    const leaderTo = (slot: LabelSlot, rect: ILabelRect, refine = false) => {
      if (
        metrics.nearbyNames &&
        (slot === LabelSlot.Below || slot === LabelSlot.AboveHigh)
      ) {
        return verticalLeader(
          rect,
          item.anchor,
          model,
          leaderObstacles,
          refine,
          lanes.reaches,
        );
      }
      const leader = leaderFor(slot, rect, item.anchor, model);
      return leader && leaderMeets(leader, leaderObstacles) ? null : leader;
    };
    const meetsKeepout = (rect: ILabelRect): boolean => {
      const cover = footprint(rect);
      const gap =
        metrics.nearbyNames && !item.interactive
          ? LABEL_KEEPOUT_GAP_PX
          : undefined;
      return keepouts.some((k) => rectsOverlap(k, cover, gap));
    };
    const place = (
      candidate: ICandidate,
      slot: LabelSlot,
      rect: ILabelRect,
      refine = false,
    ): ILabelPlacement => ({
      id: item.id,
      detail: candidate.detail,
      slot,
      rect,
      wellSize: candidate.wellSize,
      plate: candidate.plate,
      leader: leaderTo(slot, rect, refine),
      overlapped: false,
    });
    const rectFor = (candidate: ICandidate, slot: LabelSlot): ILabelRect =>
      offsetRect(
        slotRect(
          slot,
          candidate.width,
          candidate.height,
          model,
          candidate.plate === null
            ? candidate.width / 2
            : candidate.plate.wellInset + candidate.plate.wellPx / 2,
        ),
        item.anchor,
      );
    const candidates = candidatesFor(item, chip, measureText);
    const routed = (view: ILabelRect) => {
      const box = modelRects.get(item.id)!;
      let routes: ILabelRoutes | null = null;
      return (candidate: ICandidate): ILabelPlacement | null => {
        routes ??= labelRoutes(box, leaderObstacles, view);
        const plan = routes.plan(
          candidate.width,
          candidate.height,
          (rect) => fits(rect, candidate.detail) && !meetsKeepout(rect),
        );
        if (!plan) return null;
        const slot =
          plan.rect.y > item.anchor.y ? LabelSlot.Below : LabelSlot.AboveHigh;
        return {
          ...place(candidate, slot, plan.rect),
          leader: plan.leader,
        };
      };
    };

    let placement: ILabelPlacement | null = null;
    if (keepouts.length > 0 || item.reading) {
      const box = modelRects.get(item.id)!;
      const findName = (nearbyNames: boolean) =>
        preferredNamedPlacement(
          candidates,
          rectFor,
          (rect, detail) => fits(rect, detail) && !meetsKeepout(rect),
          item.reading && !nearbyNames ? leaderObstacles : keepouts,
          place,
          (!!item.protectCosts || (!!item.focused && !!item.interactive)) &&
            viewport !== null,
          nearbyNames,
          item.interactive && viewport ? routed(viewport) : undefined,
          keepouts.some((keepout) => rectInside(box, keepout, 0)),
          lanes,
        );
      placement = findName(!!metrics.nearbyNames);
      if (
        metrics.nearbyNames &&
        item.protectCosts &&
        (item.reading ||
          (item.interactive && item.priority === SELECTED_PRIORITY)) &&
        !placement?.plate
      ) {
        // A solid ring of neighbours or prices leaves no route for a leader.
        // The name identifies the hit and the gold outline identifies the
        // selected piece. Both can use the nearest clear lane without a line.
        placement = findName(false) ?? placement;
      }
    }
    // A route can surround the acting piece with prices. Keep its full
    // name close to the piece even if a price has to sit behind it.
    const tooFar = (tag: ILabelPlacement) => {
      const limit = 2 * HEX_SIZE * metrics.scale;
      if (tag.leader && leaderLength(tag.leader) > limit) return true;
      const box = modelRects.get(item.id)!;
      const { x, y, width, height } = tag.rect;
      return (
        Math.hypot(
          Math.max(0, box.x - x - width, x - box.x - box.width),
          Math.max(0, box.y - y - height, y - box.y - box.height),
        ) > limit
      );
    };
    if (
      metrics.controls &&
      // In a focused view the player needs the centre of every reachable
      // hex for movement. Keep the placement that respected those taps.
      !item.focused &&
      !isSecondaryLabel(item) &&
      item.namesAllowed &&
      (!placement || placement.detail !== LabelDetail.Full || tooFar(placement))
    ) {
      const controls = metrics.controls;
      for (const candidate of candidates) {
        if (candidate.detail !== LabelDetail.Full) continue;
        const clear = (rect: ILabelRect) =>
          fits(rect, candidate.detail) &&
          !controls.some((r) => rectsOverlap(r, footprint(rect)));
        const slot = candidate.slots.find((side) =>
          clear(rectFor(candidate, side)),
        );
        if (slot) {
          placement = place(candidate, slot, rectFor(candidate, slot));
          break;
        }
        if (!candidate.slots.includes(LabelSlot.Below)) continue;
        if (viewport) {
          const head = rectFor(candidate, LabelSlot.Above);
          const fit = fitHeadSlot(
            head,
            footprint(head),
            viewport,
            reservedChips,
          );
          if (fit && clear(fit.rect)) {
            const tag = place(candidate, fit.slot, fit.rect);
            if (!tooFar(tag)) {
              placement = tag;
              break;
            }
          }
        }
        // A target above the actor and the shot panel beside it can leave
        // just one opening. Keep the plate under the actor, with one end
        // aligned to the miniature as in the head slots.
        const below = rectFor(candidate, LabelSlot.Below);
        const inset = candidate.plate!.wellInset + candidate.wellSize / 2;
        const shifted = [
          item.anchor.x - below.width + inset,
          item.anchor.x - inset,
        ]
          .map((x) => ({ ...below, x }))
          .find(clear);
        if (shifted) {
          placement = place(candidate, LabelSlot.Below, shifted);
          break;
        }
      }
    }
    if (item.nearbyPrices?.length) {
      const nearby = (rect: ILabelRect) =>
        Math.hypot(
          rect.x + rect.width / 2 - item.anchor.x,
          rect.y + rect.height / 2 - item.anchor.y,
        ) <=
        2 * HEX_SIZE * metrics.scale;
      if (!placement?.plate || !nearby(placement.rect)) {
        // With a complete ring of destinations, a compact name at
        // overview zoom may also reach the next row of prices. On an
        // edge, preserve the clear lane out of the range instead.
        const firstRing = item.nearbyPrices.filter((cell) => cell.ring === 1);
        placement =
          besideMover(
            firstRing.length === 6 ? item.nearbyPrices : firstRing,
            keepouts,
            candidates,
            rectFor,
            (rect, detail) => nearby(rect) && fits(rect, detail),
            place,
          ) ?? placement;
      }
    }
    // The live search already tried clear direction chips. If even a chip
    // cannot fit, retain the model's own facing dart instead of painting
    // through a price or another name at the original anchor.
    if (!placement && metrics.nearbyNames && keepouts.length) continue;
    for (const candidate of placement ? [] : candidates) {
      for (const slot of candidate.slots) {
        const rect = rectFor(candidate, slot);
        if (!fits(rect, candidate.detail)) continue;
        if (
          (item.interactive || metrics.requireClearNames) &&
          meetsKeepout(rect)
        )
          continue;
        placement = place(candidate, slot, rect);
        break;
      }
      if (placement) break;
    }

    if (!placement) {
      const { slot, rect } = chipHome(item, model);
      placement = {
        id: item.id,
        detail: LabelDetail.Arrow,
        slot,
        rect,
        wellSize: chip,
        plate: null,
        leader: leaderTo(slot, rect),
        overlapped: true,
      };
    }
    // No line crosses the board. Keep priority names and fold other tags.
    const detour = metrics.finished && placement.leader?.bends?.length;
    if (
      (detour ||
        metrics.controls ||
        (metrics.nearbyNames && metrics.windows?.length)) &&
      tooFar(placement) &&
      isSecondaryLabel(item)
    ) {
      const arrow = candidates.find((c) => c.detail === LabelDetail.Arrow)!;
      const clear = (rect: ILabelRect) =>
        fits(rect, LabelDetail.Full) && !meetsKeepout(rect);
      placement = detour ? foldedHeading(item, model, chip, clear) : null;
      for (const slot of placement ? [] : arrow.slots) {
        const rect = rectFor(arrow, slot);
        if (!fits(rect, arrow.detail) || meetsKeepout(rect)) continue;
        placement = place(arrow, slot, rect);
        break;
      }
      if (!placement) continue;
    }
    if (metrics.controls && tooFar(placement))
      placement = { ...placement, leader: null };
    placed.push(placement);
    const cover = footprint(placement.rect);
    // Leave room for the selected outline between adjacent live names.
    occupied.push(
      metrics.nearbyNames && item.interactive
        ? { ...cover, x: cover.x - 2, width: cover.width + 4 }
        : cover,
    );
    if (metrics.nearbyNames && placement.leader) {
      occupied.push(...leaderSpans(placement.leader));
    }
  }

  return { placements: [...placed].reverse(), modelRects };
}
