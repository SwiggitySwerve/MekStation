/**
 * A blade's cross-sections give its forward axis and roll, and the
 * contact patch on the original rail determines its insertion depth.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IStripMesh } from './stripMesh';

import { contactPoints } from '../mounts/checks';
import { barrelFaces, section } from './barrelAxis';
import { shellTree, span } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];

/** A sliding knife has two wide bevels. The reduced mesh can retain
 * either corner of a bevel. Measure between the two faces at each
 * quarter of the height instead of depending on the highest vertex. */
function middle(contour: readonly [number, number][], z: number): number {
  const xs: number[] = [];
  for (let i = 0; i + 1 < contour.length; i += 2) {
    const [x0, z0] = contour[i],
      [x1, z1] = contour[i + 1];
    if (z0 > z === z1 > z) continue;
    xs.push(x0 + ((x1 - x0) * (z - z0)) / (z1 - z0));
  }
  return xs.length < 2 ? NaN : (Math.min(...xs) + Math.max(...xs)) / 2;
}

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);

/** Measure forward between two sections of the straight edge, before
 * its point tapers. The broad face fixes roll and the rail fixes depth. */
export function railFrame(
  mesh: IStripMesh,
  blade: Shell,
  rail: Shell,
  sliding = false,
): IFrame | undefined {
  const contacts = contactPoints(
    shellTree(mesh, blade.id),
    shellTree(mesh, rail.id),
  );
  if (!contacts.length) return;
  const origin = new Box3().setFromPoints(contacts).getCenter(new Vector3());
  const faces = barrelFaces(mesh, { kind: 'shell', shell: blade.id }, 1);
  const slice = (fraction: number, contour?: [number, number][]) => {
    const y = blade.lo[1] + span(blade, 1) * fraction;
    const cut = section(faces, Y, y, X, Z, contour);
    return cut && { ...cut, center: new Vector3(cut.x, y, cut.z) };
  };
  const edge: [number, number][] = [];
  // The slide starts tapering halfway along its length. A pivoted
  // blade carries a wide, curved heel before its straight cutting edge.
  const a = slice(sliding ? 0.2 : 0.45, edge),
    b = slice(sliding ? 0.4 : 0.75),
    tip = slice(0.97);
  if (
    !a ||
    !b ||
    !tip ||
    a.height <= a.width ||
    tip.height >= b.height / 2 ||
    tip.width >= b.width / 2
  )
    return;
  const forward = b.center.sub(a.center).normalize();
  const low = edge.reduce((p, q) => (p[1] < q[1] ? p : q));
  const high = edge.reduce((p, q) => (p[1] > q[1] ? p : q));
  const up = new Vector3(high[0] - low[0], 0, high[1] - low[1]);
  if (sliding) {
    const dz = a.height / 4;
    up.set(middle(edge, a.z + dz) - middle(edge, a.z - dz), 0, 2 * dz);
  }
  up.addScaledVector(forward, -forward.dot(up)).normalize();
  const frame = {
    origin: origin.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  if (
    !frameErrors(frame).length &&
    forward.y > 0.8 &&
    (sliding ? Math.abs(forward.z) < 0.15 : forward.z < 0) &&
    up.z > 0.5
  )
    return frame;
}
