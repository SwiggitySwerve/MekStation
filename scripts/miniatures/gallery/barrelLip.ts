/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Box3, Vector3 } from 'three';

import type { ICandidate } from './stripCandidates';

import {
  boreProbe,
  coversCircle,
  roundRing,
  section,
  type Face,
  type IBarrelShaft,
} from './barrelSections';

type Shaft = IBarrelShaft;
interface ILip {
  readonly tip: Vector3;
  readonly shaft: Shaft;
}

function surrounds(angles: number[]) {
  return angles.length >= 4 && coversCircle(angles, Math.PI * 0.9);
}

/** A deeply seated lens can simplify to a single raised vertex. Use
 * only its axial depth. The shaft locates the center, and both a planar
 * collar and a recessed inner ring must still surround that center.
 * This can corroborate a studio bore, never identify one on its own. */
export function plugLip(
  faces: readonly Face[],
  s: Shaft,
  c: ICandidate,
): ILip | undefined {
  const size = Math.min(s.width, s.height);
  if (
    c.reach > size ||
    c.hi[1] - c.lo[1] < size * 2.5 ||
    Math.max(s.width, s.height) > size * 1.1
  )
    return;
  const vertices = [...new Set(faces.flat())];
  const end = vertices.reduce(
    (d, p) => Math.max(d, p.dot(s.forward)),
    -Infinity,
  );
  const tip = s.middle
    .clone()
    .addScaledVector(s.forward, end - s.middle.dot(s.forward));
  const outer: number[] = [],
    inner: number[] = [];
  let raised = 0,
    front = Infinity,
    back = -Infinity,
    recess = Infinity;
  for (const p of vertices) {
    const d = (end - p.dot(s.forward)) / size;
    if (d > 0.2) continue;
    const v = p.clone().sub(tip);
    const x = v.dot(s.right),
      z = v.dot(s.up);
    const r = Math.hypot(x, z) / size;
    if (d < 0.04) {
      if (r > 0.55) return;
      raised++;
    } else if (d <= 0.11 && r >= 0.4 && r <= 0.67) {
      outer.push(Math.atan2(z, x));
      front = Math.min(front, d);
      back = Math.max(back, d);
    } else if (r >= 0.2 && r <= 0.33) {
      inner.push(Math.atan2(z, x));
      recess = Math.min(recess, d);
    } else return;
  }
  if (
    raised !== 1 ||
    back - front > 0.01 ||
    recess - back < 0.005 ||
    !surrounds(outer) ||
    !surrounds(inner)
  )
    return;
  return { tip, shaft: s };
}

/** A narrow, flat muzzle on a bulky jacket. Eight radial probes must
 * all see the same recessed floor, flat lip and descending outer bevel.
 * The end plane determines the firing direction only when the shaft
 * independently agrees with its normal. */
function narrowBore(
  faces: readonly Face[],
  s: Shaft,
  end: number,
  sign: number,
) {
  const frame = straight(s, sign);
  const { forward, right, up } = frame;
  const size = Math.min(s.width, s.height);
  const rim = section(faces, forward, end - size * 0.0001, right, up);
  if (!rim) return;
  const radius = (rim.width + rim.height) / 4;
  if (
    radius < size * 0.15 ||
    radius > size * 0.25 ||
    Math.abs(rim.width - rim.height) > radius * 0.05
  )
    return;
  const tip = new Vector3(sign * rim.x, sign * end, rim.z);
  if (tip.clone().sub(s.middle).cross(s.forward).length() > size * 0.13) return;
  const probe = boreProbe(
    faces,
    { ...frame, width: radius, height: radius },
    tip,
  );
  const depth = probe(0, 0);
  if (!(depth > radius * 1.5 && depth < radius * 2.5)) return;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const at = (r: number) => probe(r * Math.cos(angle), r * Math.sin(angle));
    const bevel = at(1.15);
    if (
      Math.abs(at(0.65) - depth) > radius * 0.005 ||
      Math.abs(at(0.9)) > radius * 0.005 ||
      !(bevel > radius * 0.1 && bevel < radius * 0.7)
    )
      return;
  }
  return { tip, shaft: frame };
}

function straight(s: Shaft, sign: number) {
  const forward = new Vector3(0, sign, 0),
    up = new Vector3(0, 0, 1);
  return { ...s, forward, up, right: forward.clone().cross(up) };
}

/** The board mesh can retain only a triangle at the floor and two
 * points of the projecting lip. Require a deep center hit at the floor,
 * with widely separated lip points all on the same concentric circle. */
function narrowSupport(
  faces: readonly Face[],
  s: Shaft,
  points: readonly Vector3[],
  end: number,
  sign: number,
) {
  const size = Math.min(s.width, s.height);
  const nose = points.filter((p) => end - sign * p.y < size * 0.0001);
  if (nose.length < 2 || nose.length > 4) return;
  const layers = new Map<number, Vector3[]>();
  for (const p of points) {
    const depth = end - sign * p.y;
    if (depth < size * 0.25 || depth > size * 0.5) continue;
    const row = layers.get(depth) ?? [];
    row.push(p);
    layers.set(depth, row);
  }
  const frame = straight(s, sign);
  for (const [depth, layer] of layers) {
    const circle = roundRing(layer, Math.PI * 0.95);
    if (!circle) continue;
    const { radius, distance, x, z } = circle;
    if (
      radius < size * 0.15 ||
      radius > size * 0.25 ||
      depth < radius * 1.5 ||
      depth > radius * 2.5 ||
      nose.some((p) => Math.abs(distance(p) - radius) > radius * 0.08) ||
      !nose.some((p) => nose.some((q) => q.distanceTo(p) > radius * 1.6))
    )
      continue;
    const tip = new Vector3(x, sign * end, z);
    if (tip.clone().sub(s.middle).cross(s.forward).length() > size * 0.13)
      continue;
    const center = boreProbe(faces, frame, tip)(0, 0);
    if (Math.abs(center - depth) < radius * 0.005) return { tip, shaft: frame };
  }
}

export function narrowLip(
  faces: readonly Face[],
  s: Shaft,
  c: ICandidate,
  sign: number,
  support: boolean,
): ILip | undefined {
  if (
    c.reach < 4 * Math.max(s.width, s.height) ||
    Math.hypot(s.forward.x, s.forward.z) > 0.01
  )
    return;
  const end = sign > 0 ? c.hi[1] : -c.lo[1];
  return support
    ? narrowSupport(faces, s, [...new Set(faces.flat())], end, sign)
    : narrowBore(faces, s, end, sign);
}

/** A reduced fluted jacket can lose alternate corners of each transverse
 * slice. A majority of long wall edges must run in exactly the same
 * direction around the shaft. Locate the center and diameter separately
 * from the surviving bevel. This sparse rim is corroboration only. */
export function flutedLip(
  faces: readonly Face[],
  s: Shaft,
  c: ICandidate,
  sign: number,
): ILip | undefined {
  const size = Math.min(s.width, s.height);
  if (
    c.reach < 3 * Math.max(s.width, s.height) ||
    c.hi[1] - c.lo[1] < 2 * c.reach
  )
    return;
  const end = sign > 0 ? c.hi[1] : -c.lo[1];
  const points = [...new Set(faces.flat())];
  const lip = points.filter((p) => end - sign * p.y < 0.04 * size);
  if (lip.length !== 2 || Math.abs(lip[0].y - lip[1].y) > 0.0001 * size) return;
  const edges: { base: Vector3; direction: Vector3 }[] = [];
  for (const face of faces)
    for (let i = 0; i < 3; i++) {
      const base = face[i],
        other = face[(i + 1) % 3];
      if (sign * (other.y - base.y) < size) continue;
      const direction = other.clone().sub(base).normalize();
      if (direction.distanceTo(s.forward) < 0.04)
        edges.push({ base, direction });
    }
  if (edges.length < 6) return;
  // A component median is robust to triangulation diagonals. Reject
  // the fit unless more than half the actual edges agree with it.
  const median = (key: 'x' | 'y' | 'z') =>
    edges.map((e) => e.direction[key]).sort((a, b) => a - b)[
      Math.floor(edges.length / 2)
    ];
  const forward = new Vector3(
    median('x'),
    median('y'),
    median('z'),
  ).normalize();
  const parallel = edges.filter(
    (e) => e.direction.distanceTo(forward) < 0.0001,
  );
  if (
    parallel.length <= edges.length / 2 ||
    parallel.length < 6 ||
    Math.hypot(forward.x, forward.z) > 0.01
  )
    return;
  const project = (p: Vector3) =>
    p.clone().addScaledVector(forward, (sign * end - p.y) / forward.y);
  const walls = parallel.map((e) => project(e.base));
  const center = new Box3().setFromPoints(walls).getCenter(new Vector3());
  if (!surrounds(walls.map((p) => Math.atan2(p.z - center.z, p.x - center.x))))
    return;
  const rim = points.filter((p) => {
    const d = end - sign * p.y;
    return (
      d > size * 0.05 &&
      d < size * 0.15 &&
      project(p).distanceTo(center) > size * 0.42
    );
  });
  const ring = roundRing(rim, Math.PI * 0.95);
  if (!ring) return;
  const { x, z, radius, distance } = ring;
  const tip = new Vector3(x, sign * end, z);
  if (
    radius < size * 0.45 ||
    radius > size * 0.6 ||
    tip.distanceTo(center) > size * 0.1 ||
    lip.some(
      (p) => distance(p) < radius * 0.4 || distance(p) > radius * 0.65,
    ) ||
    lip[0].distanceTo(lip[1]) < radius * 0.7
  )
    return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  return {
    tip,
    shaft: {
      middle: tip,
      forward,
      up,
      right: forward.clone().cross(up),
      width: 2 * radius,
      height: 2 * radius,
    },
  };
}
