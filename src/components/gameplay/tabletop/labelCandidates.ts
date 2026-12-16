/**
 * Tag candidates for one unit, in fallback order (full name on a normal
 * plate, full on a compact plate, abbreviation, bare chip), and the keep-out
 * pass that prefers named slots clear of the movement cost chips.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import {
  LABEL_PLATE_COMPACT,
  LABEL_PLATE_NORMAL,
  plateWidth,
} from './labelMetrics';
import { liftClear } from './labelReserve';
import { HEAD_SLOTS, isHeadSlot, SLOT_ORDER } from './labelSlots';
import {
  LabelDetail,
  type ILabelLayoutItem,
  type ILabelPlacement,
  type ILabelPlateMetrics,
  type ILabelRect,
  type LabelSlot,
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

export function candidatesFor(
  item: ILabelLayoutItem,
  chip: number,
  measureText: LabelTextMeasure | null,
): ICandidate[] {
  const candidates: ICandidate[] = [];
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
    candidates.push(
      named(LabelDetail.Full, item.fullText, LABEL_PLATE_COMPACT),
    );
    if (item.shortText.length > 0 && item.shortText !== item.fullText) {
      candidates.push(
        named(LabelDetail.Short, item.shortText, LABEL_PLATE_COMPACT),
      );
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
  ) => ILabelPlacement,
): ILabelPlacement | null {
  for (const candidate of candidates) {
    if (candidate.detail === LabelDetail.Arrow) continue;
    for (const slot of candidate.slots) {
      const rect = rectFor(candidate, slot);
      if (clear(rect, candidate.detail)) return place(candidate, slot, rect);
    }
    for (const slot of candidate.slots) {
      if (!isHeadSlot(slot)) continue;
      const rect = liftClear(rectFor(candidate, slot), keepouts);
      if (rect && clear(rect, candidate.detail))
        return place(candidate, slot, rect);
    }
  }
  return null;
}
