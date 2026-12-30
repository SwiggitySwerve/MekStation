import type { GunSide } from './hardpointTypes';

import {
  frameErrors,
  IDENTITY_FRAME,
  moduleToParent,
  type FrameVec3,
  type IFrame,
} from './frames';

type SeatFace = 'front' | 'top' | 'bottom' | 'left' | 'right';
type ContactFace = 'back' | `${GunSide}`;

// The plug expresses seat up in weapon coordinates. Its inverse rolls the
// weapon around +Y. Only an explicit underside seat permits a half-turn.
const upright = IDENTITY_FRAME.up;
const plugUp: Record<SeatFace, Partial<Record<ContactFace, FrameVec3>>> = {
  front: { back: upright },
  bottom: { bottom: [0, 0, -1] },
  top: { bottom: upright, left: [1, 0, 0], right: [-1, 0, 0] },
  left: { right: upright, bottom: [1, 0, 0] },
  right: { left: upright, bottom: [-1, 0, 0] },
};

/**
 * Place the weapon's contact point at the seat origin with opposing normals.
 * @spec docs/miniature-weapon-mounts.md
 */
export function attachmentFrame(
  seat: IFrame,
  face: SeatFace,
  contact: { readonly face: ContactFace; readonly point: FrameVec3 },
): IFrame | undefined {
  const up = plugUp[face][contact.face];
  if (!up || frameErrors(seat).length) return undefined;
  const frame = moduleToParent(seat, {
    ...IDENTITY_FRAME,
    origin: contact.point,
    up,
  });
  return frameErrors(frame).length ? undefined : frame;
}
