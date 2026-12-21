/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { FrameVec3, IFrame } from '../miniatureHierarchy/frames';
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';

import { IDENTITY_FRAME } from '../miniatureHierarchy/frames';

function matches(
  frame: IFrame,
  origin: FrameVec3,
  up: FrameVec3,
  scale: number,
) {
  const close = (a: FrameVec3, b: FrameVec3) =>
    a.every((value, i) => Math.abs(value - b[i]) < 1e-6);
  return (
    close(frame.origin, origin) &&
    close(frame.forward, IDENTITY_FRAME.forward) &&
    close(frame.up, up) &&
    Math.abs(frame.scale - scale) < 1e-6
  );
}

/** The WSP-1A uses the shared Wasp body. Shin armor passes behind the
 * upper lip and into the SRM 2 recess on both meshes. In this rolled
 * socket local +Z moves the custom rack outward without changing reach.
 * A revised socket or bracket needs a fresh clearance measurement. */
export function clearWaspShin(
  chassisId: string,
  seat: ISeatHardpoint,
): ISeatHardpoint {
  const layouts = seat.weaponLayouts;
  if (
    chassisId !== 'wasp-wsp-1l' ||
    seat.id !== 'left-shin' ||
    !layouts ||
    !matches(
      seat.anchor.rest,
      [-7.524984, 3.640556, 10.741198],
      [-1, 0, 0],
      0.973633,
    )
  )
    return seat;
  const rack = layouts.find(
    ({ slots, support }) =>
      !support &&
      slots.length === 1 &&
      !slots[0].plate &&
      slots[0].style === 'missile.srm.s1.r2',
  );
  if (!rack) return seat;
  const [slot] = rack.slots;
  if (!matches(slot.frame, [0.633, -0.2, -0.3], IDENTITY_FRAME.up, 1))
    return seat;

  const [x, y, z] = slot.frame.origin;
  const frame: IFrame = { ...slot.frame, origin: [x, y, z + 0.2] };
  return {
    ...seat,
    weaponLayouts: layouts.map((layout) =>
      layout === rack ? { slots: [{ ...slot, frame }] } : layout,
    ),
  };
}
