/**
 * Two mouths can establish the aim of a single mortar cradle. Keep the
 * distinct bores for review even when a replacement has a different face.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelFaces,
  firstHit,
  roundRing,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';

interface IMortarMouth {
  readonly tip: FrameVec3;
  readonly root: FrameVec3;
  readonly radius: number;
  readonly aperture?: number;
}

/** The receiver frame is centered between two mouths. Neither muzzle
 * can be substituted for the center of the replacement housing. */
export interface ITwinMortarFrame extends IBarrelAxis {
  readonly mouths: readonly [IMortarMouth, IMortarMouth];
  readonly separation: number;
}

/** A valid twin trim has two disjoint tubes all the way to the cut.
 * A bridge, third tube or protected face makes this ambiguous. */
function separate(faces: readonly Face[], c: ICandidate, sign: number) {
  const groups: Face[][] = [[], []];
  for (const face of faces) {
    const front = face.filter((p) => sign * (p.y - c.center[1]) > 0);
    const side = Math.sign(front[0].x - c.center[0]);
    if (!side || front.some((p) => Math.sign(p.x - c.center[0]) !== side))
      return;
    groups[side === sign ? 1 : 0].push(face);
  }
  return groups;
}

function mouthRings(points: readonly Vector3[]) {
  const fit = (plane: readonly Vector3[]) =>
    plane.length >= 4 ? roundRing(plane, Math.PI * 0.85) : undefined;
  const solid = fit(points);
  if (solid) return { outer: solid };
  const center = points
    .reduce((v, p) => v.add(p), new Vector3())
    .divideScalar(points.length);
  // A vertex splitting a straight boundary edge is not an extra corner.
  // Only remove it if it is collinear with both angular neighbours.
  if (points.length <= 8) {
    const angle = (p: Vector3) => Math.atan2(p.z - center.z, p.x - center.x);
    const sorted = [...points].sort((a, b) => angle(a) - angle(b));
    const corners = sorted.filter((p, i) => {
      const a = sorted[(i + sorted.length - 1) % sorted.length].clone().sub(p);
      const b = sorted[(i + 1) % sorted.length].clone().sub(p);
      return (
        a.dot(b) >= 0 ||
        a.clone().cross(b).length() > a.length() * b.length() * 1e-5
      );
    });
    const outer = fit(corners);
    if (outer) return { outer };
  }
  const radii = points.map((p) => p.distanceTo(center));
  const split = (Math.min(...radii) + Math.max(...radii)) / 2;
  const outer = fit(points.filter((_, i) => radii[i] > split));
  const inner = fit(points.filter((_, i) => radii[i] <= split));
  if (
    !outer ||
    !inner ||
    Math.hypot(outer.x - inner.x, outer.z - inner.z) > outer.radius * 0.01 ||
    inner.radius < outer.radius * 0.55 ||
    inner.radius > outer.radius * 0.85
  )
    return;
  return { outer, aperture: inner.radius };
}

function mouth(faces: readonly Face[], c: ICandidate, sign: number) {
  if (!faces.length) return;
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, sign, 0),
    z = new Vector3(0, 0, 1);
  const base = sign * c.center[1];
  // Use the rising centerline only to find the muzzle plane. The actual
  // plane normal, not a projected box, supplies the firing direction.
  const seed = new Vector3();
  for (let i = 0; i < 7; i++) {
    const depth = base + (0.05 + 0.1 * i) * c.reach;
    const slice = section(faces, y, depth, x, z);
    if (!slice) return;
    seed.addScaledVector(new Vector3(slice.x, sign * depth, slice.z), i - 3);
  }
  seed.normalize();
  const points = [...new Set(faces.flat())];
  const end = points.reduce((n, p) => Math.max(n, p.dot(seed)), -Infinity);
  const ring = points.filter((p) => end - p.dot(seed) < c.width * 0.5 * 0.035);
  if (ring.length < 4) return;
  const offset = ring.map((p) => p.clone().sub(ring[0]));
  const longest = (a: Vector3, b: Vector3) =>
    a.lengthSq() > b.lengthSq() ? a : b;
  const span = offset.reduce(longest);
  const forward = offset
    .map((p) => span.clone().cross(p))
    .reduce(longest)
    .normalize();
  if (forward.dot(seed) < 0) forward.negate();
  if (forward.distanceTo(seed) > 0.04 || forward.y * sign <= 0) return;
  const up = z.clone().projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const depth = ring[0].dot(forward);
  const fitted = mouthRings(
    ring.map((p) => new Vector3(p.dot(right), 0, p.dot(up))),
  );
  if (!fitted) return;
  const { outer, aperture } = fitted;
  if (offset.some((p) => Math.abs(p.dot(forward)) > outer.radius * 0.001))
    return;
  const tip = forward
    .clone()
    .multiplyScalar(depth)
    .addScaledVector(right, outer.x)
    .addScaledVector(up, outer.z);
  const reach = (tip.y - c.center[1]) / forward.y;
  if (!(reach > 2 * outer.radius)) return;
  const root = tip.clone().addScaledVector(forward, -reach);
  const contour: [number, number][] = [];
  const support = section(faces, y, base, x, z, contour);
  if (
    !support ||
    Math.hypot(root.x - support.x, root.z - support.z) >
      Math.min(support.width, support.height) * 0.2
  )
    return;
  for (const t of [0.2, 0.4, 0.6, 0.8]) {
    const wall = section(faces, forward, depth - reach * t, right, up);
    if (
      !wall ||
      Math.hypot(wall.x - outer.x, wall.z - outer.z) >
        Math.min(wall.width, wall.height) * 0.055
    )
      return;
  }
  if (aperture !== undefined) {
    const ray = new Ray(
      tip.clone().addScaledVector(forward, outer.radius * 0.1),
      forward.clone().negate(),
    );
    const floor = firstHit(ray, faces);
    if (!(floor > outer.radius * 0.12 && floor < outer.radius)) return;
  }
  const observation: IMortarMouth = {
    tip: tip.toArray(),
    root: root.toArray(),
    radius: outer.radius,
    ...(aperture === undefined ? {} : { aperture }),
  };
  return { tip, forward, observation, contour };
}

export function twinMortarFrame(
  mesh: IStripMesh,
  c: ICandidate,
  sign: number,
): ITwinMortarFrame | undefined {
  if (
    !c.twin ||
    c.kind !== 'trim' ||
    !c.ring ||
    c.openings ||
    !mesh.shells[c.shell] ||
    Math.abs(sign) !== 1
  )
    return;
  const parts = separate(barrelFaces(mesh, c, sign), c, sign);
  if (!parts) return;
  const [left, right] = parts.map((p) => mouth(p, c, sign));
  if (!left || !right || left.forward.distanceTo(right.forward) > 0.04) return;
  const radius = Math.min(left.observation.radius, right.observation.radius);
  const forward = left.forward.clone().add(right.forward).normalize();
  const across = right.tip.clone().sub(left.tip);
  if (
    Math.abs(left.observation.radius - right.observation.radius) >
      radius * 0.01 ||
    Math.abs(across.dot(forward)) > radius * 0.2 ||
    across.length() <= 2 * radius
  )
    return;
  across.projectOnPlane(forward);
  const separation = across.length();
  const up = across.normalize().cross(forward).normalize();
  const lateral = forward.clone().cross(up);
  const tip = left.tip.clone().lerp(right.tip, 0.5);
  const reach = (tip.y - c.center[1]) / forward.y;
  const support = [...left.contour, ...right.contour].map(
    ([x, z]) => new Vector3(x, c.center[1], z),
  );
  const extent = (axis: Vector3) => {
    const d = support.map((p) => p.dot(axis));
    return Math.max(...d) - Math.min(...d);
  };
  return {
    frame: {
      origin: tip.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    mouths: [left.observation, right.observation],
    separation,
    reach,
    width: extent(lateral),
    height: extent(up),
  };
}
