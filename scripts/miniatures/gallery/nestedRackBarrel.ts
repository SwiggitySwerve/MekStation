/**
 * A tapered chest jacket can conceal a separate bored shaft. Measure the
 * shaft's direction and the jacket's own recessed mouth before removing both.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import {
  barrelFaces,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { profile } from './stripArmBore';
import { frontFace, type ICandidate } from './stripCandidates';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** A separate cylindrical core, a tapering shroud and a surviving mount
 * must all meet. A similar projection on the belt is not a second cannon. */
export function nestedCannon(
  mesh: IStripMesh,
  edits: StripEdits,
  location: MechLocation,
  window: { sign: number; inside: number; outside: number; above: number },
): IRemoval | undefined {
  const { sign, inside, outside, above } = window;
  const parts = mesh.shells.filter(
    (s) =>
      s.lo[2] > above &&
      s.lo[1] > 0 &&
      span(s, 1) > 2 * span(s, 2) &&
      span(s, 1) > 4 * span(s, 0) &&
      [s.lo[0], s.hi[0]].every((x) => sign * x > inside && sign * x < outside),
  );
  if (parts.length !== 2) return;
  const [core, jacket] = parts.sort((a, b) => span(a, 1) - span(b, 1));
  if (!core.lo.every((v, k) => v > jacket.lo[k] && core.hi[k] < jacket.hi[k]))
    return;
  const inner = barrelFaces(mesh, { kind: 'shell', shell: core.id }, 1);
  const shell = {
    kind: 'shell' as const,
    shell: jacket.id,
    insert: core.id,
    lo: jacket.lo,
    hi: jacket.hi,
  };
  const outer = barrelFaces(mesh, shell, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const slices = [0.25, 0.5, 0.85].map((t) => {
    const d = core.lo[1] + span(core, 1) * t;
    const a = section(inner, y, d, x, z),
      b = section(outer, y, d, x, z);
    if (
      !a ||
      !b ||
      a.width < 0.5 * b.width ||
      2 * Math.abs(a.x - b.x) + a.width >= b.width ||
      2 * Math.abs(a.z - b.z) + a.height >= b.height
    )
      return;
    return {
      p: new Vector3(a.x, d, a.z),
      width: a.width,
      height: a.height,
      shroud: b.height,
    };
  });
  const [start, mid, end] = slices;
  if (
    !start ||
    !mid ||
    !end ||
    start.shroud < 1.5 * end.shroud ||
    slices.some(
      (s) =>
        !s ||
        Math.abs(s.width - mid.width) > 0.12 * mid.width ||
        Math.abs(s.height - mid.height) > 0.12 * mid.height,
    )
  )
    return;
  const forward = end.p.clone().sub(start.p).normalize();
  if (
    forward.y < 0.95 ||
    mid.p.clone().sub(start.p).cross(forward).length() > 0.04 * mid.width
  )
    return;
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const d = outer.reduce(
    (max, face) => Math.max(max, ...face.map((v) => v.dot(forward))),
    -Infinity,
  );
  const rim = section(outer, forward, d - span(core, 0) / 4, right, up);
  if (!rim) return;
  const { width, height } = rim;
  const tip = forward
    .clone()
    .multiplyScalar(d)
    .addScaledVector(right, rim.x)
    .addScaledVector(up, rim.z);
  const visible = frontFace(mesh, undefined, tip.x, tip.z, 1);
  if (
    Math.abs(width - height) > 0.1 * width ||
    tip.clone().sub(mid.p).cross(forward).length() > 0.12 * width ||
    !parts.some((s) => s.id === visible.shell)
  )
    return;
  const { shell: support, depth } = frontFace(mesh, shell, tip.x, tip.z, 1);
  if (support === undefined || tip.y - depth <= 3 * width) return;
  const connected = new ShellContacts(mesh).neighbors(core.id);
  if (!connected.includes(jacket.id) || !connected.includes(support)) return;
  const candidate: ICandidate = {
    ...shell,
    support,
    center: [tip.x, depth, tip.z],
    width,
    height,
    reach: tip.y - depth,
  };
  const axis = seatedBarrel(
    mesh,
    candidate,
    outer,
    { middle: mid.p, forward, right, up, width, height },
    tip,
  );
  if (!axis) return;
  const { center, rim: edge } = profile(mesh, candidate, axis);
  if (
    !(center > 0.25 && center < 0.5) ||
    edge.some((v) => !(v >= 0 && v < center / 2))
  )
    return;
  const triangles = [...jacket.triangles, ...core.triangles];
  if (!edits.remove(triangles)) return;
  return {
    location,
    rear: false,
    kind: 'shell',
    axis,
    width,
    height,
    reach: axis.reach,
    center: applyFrame(axis.frame, [0, -axis.reach, 0]),
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
}

/** The simplified plate can sit farther back. Compare only the shared
 * length after proving both independent bores terminate at the same lip. */
export function sameNestedCannon(a: IBarrelAxis, b: IBarrelAxis): boolean {
  const reach = Math.min(a.reach, b.reach);
  return (
    Math.abs(a.reach - b.reach) <= Math.min(a.width, b.width) * 0.15 &&
    barrelAxesAgree({ ...a, reach }, { ...b, reach })
  );
}
