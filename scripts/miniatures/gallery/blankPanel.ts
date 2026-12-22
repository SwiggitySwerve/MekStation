/**
 * Dimensions are measured on the artist mesh. A blank backing plate
 * describes placement only, never a source bore pattern or removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  HEEL_INSET,
  type IPodFace,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

function panelInSeat(
  seat: ISeatHardpoint,
  { width, height, front }: IPodFace,
  backing: number,
) {
  return {
    ...seat,
    collarFront: front,
    podFace: { width, height, front },
    emptyCover: { width, height, depth: front + backing },
  };
}

/** A detachable insert already measures the opening in local coordinates.
 * Use only after probing the artist wall behind the insert for coverage. */
export function retainedPanel(seat: ISeatHardpoint): ISeatHardpoint {
  const { barrelFit: fit, ...base } = seat;
  if (!fit || fit.estimated || !(fit.front > HEEL_INSET))
    throw Error('Missing launcher panel measurement ' + seat.id);
  const panel = panelInSeat(base, fit, HEEL_INSET);
  return {
    ...panel,
    emptyCover: { ...panel.emptyCover, retainDoor: true },
  };
}

/** Relief extends from the contact to the new face. Backing extends
 * behind the embedded anchor, ensuring contact even with an empty bay. */
export function fitBlankPanel(
  seat: ISeatHardpoint,
  span: number,
  rise: number,
  relief = Math.min(span, rise) / 9,
  backing = HEEL_INSET * seat.anchor.rest.scale,
): ISeatHardpoint {
  const { scale } = seat.anchor.rest;
  const width = span / scale,
    height = rise / scale;
  const front = HEEL_INSET + relief / scale;
  return panelInSeat(seat, { width, height, front }, backing / scale);
}
