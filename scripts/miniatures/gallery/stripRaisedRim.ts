/**
 * Raised details on a flat cartridge can split one depth region into
 * several when each row is normalized against its most prominent point.
 * Require agreement with both absolute depth maps and the actual triangles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { type Quaternion, Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh } from './stripMesh';

import { barrelFaces, firstHit } from './barrelAxis';
import { wellDepthFits } from './stripWellsPatch';

interface IScannedWell {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly recess: number;
  readonly bottom: number;
}

interface IRimInput {
  readonly mesh: IStripMesh;
  readonly shell: number;
  readonly sign: number;
  readonly span: number;
  readonly expected: number;
  readonly face: ILauncherOutline | undefined;
  readonly view: { readonly inverse: Quaternion; readonly front: number };
  readonly low: readonly IScannedWell[];
  readonly high: readonly IScannedWell[];
}

/** Each well must have one distinct match on each map. A map samples in
 * hundredths of the shell span. The lip is just above the shallowest
 * closed sample and the actual floor just below the deepest one. */
export function confirmsRaisedRim({
  mesh,
  shell,
  sign,
  span,
  expected,
  view,
  face,
  low,
  high,
}: IRimInput): boolean {
  if (
    !face?.wells ||
    face.ramp ||
    face.projected ||
    !isPodProfile(face) ||
    face.wells.length !== expected ||
    low.length !== expected ||
    high.length !== expected ||
    expected < 4 ||
    !(span > 0)
  )
    return false;
  // This recovery is only for one flat bank. A row of shallower holes
  // could be vents alongside a smaller launcher, even on a shared lip.
  const reference = high[0];
  if (
    [...low, ...high].some(
      (w) => w.recess !== reference.recess || w.bottom !== reference.bottom,
    )
  )
    return false;
  const rotation = view.inverse.clone().invert();
  const normal = new Vector3(...face.frame.forward);
  if (normal.clone().applyQuaternion(rotation).y * sign < 0.9999) return false;
  const faces = barrelFaces(mesh, { kind: 'shell', shell }, sign);
  const inward = normal.clone().negate();
  const scans = [low.slice(), high.slice()];
  for (const { x, z, radius, extension } of face.wells) {
    if (extension !== undefined) return false;
    const mouth = new Vector3(...applyFrame(face.frame, [x, 0, z]));
    const origin = mouth.clone().addScaledVector(normal, span);
    const depth = firstHit(new Ray(origin, inward), faces) - span;
    if (!wellDepthFits(depth, radius)) return false;
    const local = mouth.applyQuaternion(rotation);
    const top = (view.front - sign * local.y) / span;
    const bottom = top + depth / span;
    for (const scan of scans) {
      const index = scan.findIndex((w) => {
        const tolerance = Math.min(radius, w.radius) * 0.1;
        return (
          Math.hypot(w.x - local.x, w.y + sign * local.z) <= tolerance &&
          Math.abs(w.radius - radius) <= tolerance &&
          top <= w.recess &&
          top >= w.recess - 0.01 &&
          bottom >= w.bottom &&
          bottom <= w.bottom + 0.01
        );
      });
      if (index < 0) return false;
      scan.splice(index, 1);
    }
  }
  return true;
}
