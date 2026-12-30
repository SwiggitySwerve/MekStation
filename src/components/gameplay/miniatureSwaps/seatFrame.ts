/**
 * Where a weapon stands on a connection point: the frame of the point, turned
 * to the armor, with one of the weapon's own pads on it.
 * @spec docs/miniature-weapon-mounts.md
 */
import { attachmentFrame } from '../miniatureHierarchy/attachmentFrame';
import {
  cross,
  type FrameVec3,
  type IFrame,
} from '../miniatureHierarchy/frames';

export type SeatFace = Parameters<typeof attachmentFrame>[1];
export type AttachmentContact = Parameters<typeof attachmentFrame>[2];

interface IPoint {
  readonly face: SeatFace;
  readonly origin: FrameVec3;
  readonly normal?: FrameVec3;
  readonly forward?: FrameVec3;
  readonly rear?: true;
}

const UP: FrameVec3 = [0, 0, 1];
const OUT: Readonly<Record<Exclude<SeatFace, 'front'>, FrameVec3>> = {
  top: UP,
  bottom: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
};
const flipped = ([x, y, z]: FrameVec3): FrameVec3 => [-x, -y, -z];
const unit = (v: FrameVec3): FrameVec3 => {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
};

/** The point's frame and the side of the weapon which meets the armor. A
 * weapon aimed backward shows its other side to the same armor. */
function pointFrame(
  { face, origin, normal, forward: hint, rear }: IPoint,
  scale: number,
): readonly [IFrame, SeatFace] {
  const ahead: FrameVec3 = [0, rear ? -1 : 1, 0];
  if (face === 'front') {
    if (!normal) return [{ origin, forward: ahead, up: UP, scale }, face];
    const up = cross(unit(cross(normal, UP)), normal);
    return [{ origin, forward: normal, up, scale }, face];
  }
  const out = normal ?? OUT[face];
  const forward = unit(cross(out, cross(hint ?? ahead, out)));
  if (face === 'top' || face === 'bottom') {
    const up = face === 'top' ? out : flipped(out);
    return [{ origin, forward, up, scale }, face];
  }
  const side = forward[1] > 0 ? face : face === 'right' ? 'left' : 'right';
  const up = side === 'right' ? cross(out, forward) : cross(forward, out);
  return [{ origin, forward, up, scale }, side];
}

/** The first pad which suits the point, or nothing where none does. */
export function seatedFrame(
  point: IPoint,
  contacts: readonly AttachmentContact[],
  scale: number,
): IFrame | undefined {
  const [frame, face] = pointFrame(point, scale);
  for (const contact of contacts) {
    const found = attachmentFrame(frame, face, contact);
    if (found) return found;
  }
}
