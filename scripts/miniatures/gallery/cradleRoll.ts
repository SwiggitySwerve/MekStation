/**
 * Use the line between two existing sockets to clock a replacement on the
 * lower one. The two mouths do not identify the replacement weapon.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IBarrelAxis } from './barrelAxis';
import type { IRemoval } from './types';

interface ICradle {
  readonly top: IBarrelAxis;
  readonly bottom: IBarrelAxis;
  readonly cradle: Pick<IRemoval, 'center'>;
  readonly pitch: number;
  readonly backed: (x: number, y: number, z: number) => boolean;
}

/** Two lobes joined by a narrow bridge distinguish a canted receiver
 * from unrelated bores on an uninterrupted, world-upright plate. */
export function cradleFrame({
  top,
  bottom,
  cradle,
  pitch,
  backed,
}: ICradle): IFrame | undefined {
  const { frame } = bottom;
  const forward = new Vector3(...frame.forward);
  const up = new Vector3(...top.frame.origin).sub(new Vector3(...frame.origin));
  if (
    !(pitch > 0 && forward.y > 0 && up.z > 0) ||
    Math.abs(up.dot(forward)) > pitch * 0.04
  )
    return;
  up.projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const y = cradle.center[1];
  const center = new Vector3(...frame.origin).lerp(
    new Vector3(...top.frame.origin),
    0.5,
  );
  center.addScaledVector(forward, (y - center.y) / forward.y);
  const onCap = (u: number, v: number) =>
    backed(
      center.x + pitch * (u * right.x + v * up.x),
      y,
      center.z + pitch * (u * right.z + v * up.z),
    );
  if (!onCap(0, 0)) return;
  for (const side of [-0.5, 0.5]) {
    if (onCap(side, 0) || !onCap(side, -0.5) || !onCap(side, 0.5)) return;
  }
  return { ...frame, up: up.toArray() };
}
