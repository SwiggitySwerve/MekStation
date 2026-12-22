/**
 * Measure a single, already selected artist barrel. Neither the bounding
 * box nor the most forward vertex alone defines the direction of its bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { flutedLip, narrowLip, plugLip } from './barrelLip';
import { raisedCollarLip, tiltedRing } from './barrelRim';
import {
  boreProbe,
  firstHit,
  roundRing,
  section,
  type Face,
  type IBarrelShaft,
  type ISection,
  type ITransverseCircle,
} from './barrelSections';
import { shellTree, tip as shellTip } from './stripShellGeometry';

export {
  boreProbe,
  firstHit,
  roundRing,
  section,
  type Face,
} from './barrelSections';

export interface IBarrelAxis {
  /** Muzzle center, looking out along the bore. All lengths are model units. */
  readonly frame: IFrame;
  /** Radius of a traced circular opening surrounding the inscribed plug. */
  readonly socketRadius?: number;
  readonly width: number;
  readonly height: number;
  /** Distance from the muzzle back to the surviving mounting surface. */
  readonly reach: number;
}

interface ISlice extends ISection {
  readonly d: number;
}

/** Normalize against the observed ellipse, allowing low-poly chords. */
const MAX_RIM_RADIUS = 1.15;
const rimRadius = (rim: ISection, x: number, z: number) =>
  2 * Math.hypot((x - rim.x) / rim.width, (z - rim.z) / rim.height);

/** A fused barrel shares a shell with the arm. Keep its selected side of
 * the collar, including triangles that cross the actual trim plane. */
export function barrelFaces(
  mesh: IStripMesh,
  c: ICandidate | { kind: 'shell'; shell: number },
  sign: number,
): Face[] {
  return selectedFaces(mesh, c, sign);
}

function selectedFaces(
  mesh: IStripMesh,
  c: ICandidate | { kind: 'shell'; shell: number },
  sign: number,
  retainedCollar?: number,
): Face[] {
  const faces: Face[] = [];
  const points = new Map<number, Vector3>();
  const vertex = (i: number) => {
    const id = mesh.indices[i];
    let point = points.get(id);
    if (!point) {
      point = new Vector3().fromArray(mesh.positions, id * 3);
      points.set(id, point);
    }
    return point;
  };
  for (const f of mesh.shells[c.shell].triangles) {
    const t = 3 * f;
    const face: Face = [vertex(t), vertex(t + 1), vertex(t + 2)];
    if (c.kind === 'trim') {
      const front = face.filter((p) => sign * (p.y - c.center[1]) > 0);
      if (
        !front.length ||
        front.some(
          (p) =>
            p.x < c.lo[0] ||
            p.x > c.hi[0] ||
            p.z < c.lo[2] ||
            p.z > c.hi[2] ||
            p.y < c.lo[1] ||
            p.y > c.hi[1],
        )
      )
        continue;
    }
    if (retainedCollar === undefined) {
      if (mesh.protectedFaces.has(f)) return [];
    } else if (
      face.some((p) => p.y >= retainedCollar) &&
      mesh.materialByTriangle[f] !== M.Helmet
    )
      return [];
    faces.push(face);
  }
  return faces;
}

export interface IShroudSections {
  readonly sleeve: readonly ISection[];
  readonly inside: readonly Face[];
  readonly sign: number;
  readonly reach: number;
}

/** A separate core can extend past a fused outer jacket. Check that the
 * narrow end runs inside the jacket and emerges within its outline. This
 * establishes containment only, never a measured firing direction. */
export function runsInsideShroud(
  mesh: IStripMesh,
  shroud: ICandidate,
  core: number,
  sign: number,
  reach: number,
): IShroudSections | undefined {
  const outside = barrelFaces(mesh, shroud, sign);
  const inside = barrelFaces(mesh, { kind: 'shell', shell: core }, sign);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, sign, 0),
    z = new Vector3(0, 0, 1);
  const base = sign * shroud.center[1];
  const sleeve: ISection[] = [];
  const contained = [0.65, 0.8, 0.95, 1].every((t) => {
    const depth = base + Math.min(t, 0.95) * shroud.reach;
    const outer = section(outside, y, depth, x, z);
    const inner = section(
      inside,
      y,
      t === 1 ? base + (shroud.reach + reach) / 2 : depth,
      x,
      z,
    );
    if (!outer || !inner) return false;
    if (t !== 1) sleeve.push(outer);
    return (
      inner.width >= outer.width * 0.4 &&
      inner.height >= outer.height * 0.4 &&
      2 * Math.abs(inner.x - outer.x) + inner.width < outer.width &&
      2 * Math.abs(inner.z - outer.z) + inner.height < outer.height
    );
  });
  if (contained) return { sleeve, inside, sign, reach };
}

function diameter(sections: readonly ISection[], key: 'width' | 'height') {
  const ordered = sections.map((s) => s[key]).sort((a, b) => a - b);
  return (
    (ordered[Math.floor((ordered.length - 1) / 2)] +
      ordered[Math.floor(ordered.length / 2)]) /
    2
  );
}

function shaftSamples(slices: readonly ISlice[]) {
  const width = diameter(slices, 'width'),
    height = diameter(slices, 'height'),
    size = Math.min(width, height);
  if (size < Math.max(width, height) * 0.42) return;
  const samples = slices.filter(
    (s) =>
      Math.abs(s.width - width) <= width * 0.14 &&
      Math.abs(s.height - height) <= height * 0.14,
  );
  if (samples.length >= slices.length - 1)
    return { samples, size, width, height };
}

/** A collar can span more than one sample. Require every section beyond
 * it to agree, including the spaces between the usual samples. */
function frontShaft(slice: (t: number) => ISlice | undefined) {
  const front = Array.from({ length: 13 }, (_, i) => slice((6 + i) / 20));
  if (!front.every((s) => !!s)) return;
  const fit = shaftSamples(front);
  if (fit?.samples.length === front.length) return fit;
}

function singleShell(c: ICandidate) {
  return c.kind === 'shell' && c.insert === undefined && !c.fittings?.length;
}

/** Fit the shaft before the widening collar and the muzzle bevel can
 * bias the line. Reject a tapered spike, a bend, or an asymmetric fin. */
function shaft(
  faces: readonly Face[],
  c: ICandidate,
  sign: number,
  profile: 'ordinary' | 'taper' | 'collar' = 'ordinary',
) {
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, sign, 0),
    z = new Vector3(0, 0, 1);
  // A deeply seated plug may expose only its bevel. Its separate shell
  // still gives us the whole axis, but only the support ray sets its reach.
  const length = c.hi[1] - c.lo[1];
  const buried =
    c.kind === 'shell' &&
    c.reach < Math.min(c.width, c.height) * 0.5 &&
    length > Math.max(c.width, c.height) * 2;
  const depth = buried ? length : c.reach;
  const slice = (t: number) => {
    const d = sign * c.center[1] + c.reach - (1 - t) * depth;
    const s = section(faces, y, d, x, z);
    return s && { ...s, d };
  };
  const slices = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65].map(slice);
  if (!slices.every((s) => !!s)) return;
  // One slice may land on a flange or vent. Leave it out of the fit
  // only if the other five agree and its center still follows the shaft.
  let fit = profile === 'ordinary' ? shaftSamples(slices) : undefined;
  if (profile === 'collar') {
    // A raised flange can bias both rear centers even when reduction
    // brings its height back inside the ordinary shaft tolerance.
    const front = frontShaft(slice);
    if (
      !front ||
      !slices
        .slice(0, 2)
        .every(
          (s) =>
            s.height > front.height * 1.08 &&
            s.height < front.height * 1.25 &&
            Math.abs(s.width - front.width) <= front.width * 0.14,
        )
    )
      return;
    slices.push(...front.samples);
    fit = front;
  } else if (profile === 'taper') {
    // A broken rim requires extra evidence. Both ends must contain a
    // stable shaft, narrowing gently toward the tip in both dimensions.
    const ends = [0.1, 0.15, 0.2, 0.25, 0.75, 0.8, 0.85, 0.9].map(slice);
    if (!ends.every((s) => !!s)) return;
    const base = shaftSamples(ends.slice(0, 4)),
      nose = shaftSamples(ends.slice(4));
    if (
      !base ||
      !nose ||
      !(['width', 'height'] as const).every(
        (k) => nose[k] >= base[k] * 0.68 && nose[k] <= base[k] * 0.96,
      )
    )
      return;
    fit = { ...nose, samples: [...base.samples, ...nose.samples] };
    slices.push(...ends);
  } else if (!fit) {
    // A symmetric fin can occupy most of the middle. Require the two ends
    // to agree independently and keep every center in the straightness test.
    const ends = [0.1, 0.15, 0.2, 0.25, 0.7, 0.75, 0.8, 0.85].map(slice);
    if (!ends.every((s) => !!s)) return;
    const outer = shaftSamples(ends);
    if (
      outer &&
      slices
        .slice(2, 5)
        .every(
          (s) => s.width > outer.width * 1.14 || s.height > outer.height * 1.14,
        )
    ) {
      fit = outer;
      slices.push(...ends);
    } else {
      // Repeated grooves can coincide with several sample planes. Require
      // a whole interleaved set on the shaft and keep every original center
      // in the line fit, including the grooves.
      if (c.kind !== 'shell') return;
      const between = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map(slice);
      if (!between.every((s) => !!s)) return;
      const solid = shaftSamples(between);
      if (
        !solid ||
        solid.samples.length !== between.length ||
        slices.some(
          (s) =>
            Math.abs(s.width - solid.width) > solid.width * 0.25 ||
            Math.abs(s.height - solid.height) > solid.height * 0.25,
        )
      ) {
        // A long collar can occupy both rear samples. Require every
        // slice beyond it to agree, including the spaces between the
        // usual samples. The collar centers still have to follow the line.
        if (!singleShell(c) || c.reach < 3 * Math.max(c.width, c.height))
          return;
        const barrel = frontShaft(slice);
        if (
          !barrel ||
          !slices
            .slice(0, 2)
            .every(
              (s) =>
                s.width > barrel.width * 1.14 &&
                s.height > barrel.height * 1.14,
            )
        )
          return narrowingShaft(faces, c, sign, slices);
        slices.push(...barrel.samples);
        fit = barrel;
      } else {
        slices.push(...between);
        fit = { ...solid, samples: slices };
      }
    }
  }
  const { samples, size } = fit;
  const mean = (key: keyof (typeof samples)[number]) =>
    samples.reduce((sum, p) => sum + p[key], 0) / samples.length;
  const middle = new Vector3(mean('x'), sign * mean('d'), mean('z'));
  const offset = (p: (typeof samples)[number]) =>
    new Vector3(p.x, sign * p.d, p.z).sub(middle);
  const line = new Vector3();
  for (const p of samples)
    line.addScaledVector(offset(p), p.d - sign * middle.y);
  const forward = line.normalize();
  if (forward.y * sign < 0.83) return;
  if (
    slices.some(
      (p) =>
        offset(p).cross(forward).length() >
        size * (samples.includes(p) ? 0.055 : 0.1),
    )
  )
    return;
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const sections: ISection[] = [];
  for (const sample of samples) {
    const depth =
      middle.dot(forward) + (sign * sample.d - middle.y) / forward.y;
    const cross = section(faces, forward, depth, right, up);
    if (!cross) return;
    sections.push(cross);
  }
  return {
    middle,
    forward,
    up,
    right,
    width: diameter(sections, 'width'),
    height: diameter(sections, 'height'),
  };
}

type Shaft = IBarrelShaft;

/** A flat recessed floor surrounded by a raised lip on all four sides. */
function recessedFloor(faces: readonly Face[], s: Shaft, tip: Vector3) {
  const size = Math.min(s.width, s.height);
  const probe = boreProbe(faces, s, tip);
  const floor = probe(0, 0);
  if (!(floor > size * 0.06 && floor < size * 0.3)) return false;
  for (const [x, z] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    if (
      Math.abs(probe(x * 0.12, z * 0.12) - floor) > size * 0.005 ||
      probe(x * 0.3, z * 0.3) > floor - size * 0.04
    )
      return false;
  }
  return true;
}

/** A chipped lip can skew the last slice of a recessed bore. Correct it
 * only if the shaft stays centered up to the bevel. */
function recessedBore(faces: readonly Face[], s: Shaft, rim: Vector3) {
  const { middle, forward, up, right, width, height } = s;
  const size = Math.min(width, height);
  const end = rim.dot(forward);
  const tip = middle
    .clone()
    .addScaledVector(forward, end - middle.dot(forward));
  if (tip.distanceTo(rim) < size * 0.055 || !recessedFloor(faces, s, tip))
    return;
  for (const d of [0.3, 0.55, 0.8]) {
    const slice = section(faces, forward, end - d * size, right, up);
    if (
      !slice ||
      Math.hypot(slice.x - tip.dot(right), slice.z - tip.dot(up)) >
        size * 0.015 ||
      Math.abs(slice.width - width) > width * 0.1 ||
      Math.abs(slice.height - height) > height * 0.1
    )
      return;
  }
  return { kind: 'correction' as const, tip, shaft: s };
}

/** Look down the bore for a hole, lens or bevel. A featureless end cap
 * on an otherwise plausible rod is insufficient evidence for a muzzle. */
function muzzle(
  faces: readonly Face[],
  s: Shaft,
  taper = false,
  ringCenter?: Vector3,
) {
  const { middle, forward, up, right, width, height } = s;
  let tip = -Infinity;
  for (const face of faces)
    for (const p of face) tip = Math.max(tip, p.dot(forward));
  const size = Math.min(width, height);
  const contour: [number, number][] | undefined = taper ? [] : undefined;
  const rim = section(
    faces,
    forward,
    tip - size * (taper ? 0.25 : 0.035),
    right,
    up,
    contour,
  );
  if (
    !rim ||
    rim.width < width * 0.25 ||
    rim.height < height * 0.25 ||
    Math.hypot(rim.x - middle.dot(right), rim.z - middle.dot(up)) > size * 0.18
  )
    return;
  if (
    contour &&
    (rim.width < width * 0.75 ||
      rim.height < height * 0.75 ||
      contour.some(([x, z]) => rimRadius(rim, x, z) > MAX_RIM_RADIUS))
  )
    return;
  const center =
    ringCenter ??
    forward
      .clone()
      .multiplyScalar(tip)
      .addScaledVector(right, rim.x)
      .addScaledVector(up, rim.z);
  const probe = boreProbe(faces, s, center);
  const middleHit = probe(0, 0);
  // Opposed samples cancel the slope of a plain oblique end cap.
  const pairs = [0.3, 0.44]
    .flatMap((t) => [
      [probe(-t, 0), probe(t, 0)],
      [probe(0, -t), probe(0, t)],
    ])
    .filter(([a, b]) => Math.max(a, b) < size * 0.3);
  if (
    pairs.length < 2 ||
    !pairs.some(([a, b]) => Math.abs((a + b) / 2 - middleHit) > size * 0.006)
  ) {
    // A convex lens can meet the outer rim at the same depth as its
    // center. Look just inside that rim. Require relief of the same sign
    // on all four sides so a tilted cap or a single nick cannot qualify.
    if (taper || middleHit > size * 0.3) return;
    const inner = [
      probe(-0.25, 0),
      probe(0.25, 0),
      probe(0, -0.25),
      probe(0, 0.25),
    ];
    if (
      inner.some((d) => d > size * 0.3) ||
      !(
        inner.every((d) => d > middleHit + size * 0.02) ||
        inner.every((d) => d < middleHit - size * 0.02)
      )
    )
      return;
  }
  return center;
}

/** Both end planes must establish the same cylinder. The observed lip
 * and every point on the shell must also fit that cylinder. */
function tiltedBevel(faces: readonly Face[], s: Shaft, c: ICandidate) {
  if (
    c.reach < 2 * Math.max(s.width, s.height) ||
    Math.hypot(s.forward.x, s.forward.z) < 0.04
  )
    return;
  const points = [...new Set(faces.flat())];
  const size = Math.min(s.width, s.height);
  const projected = points.map((p) => p.dot(s.forward));
  const end = projected.reduce((a, b) => Math.max(a, b));
  const base = projected.reduce((a, b) => Math.min(a, b));
  const rear = tiltedRing(
    points.filter((_, i) => projected[i] - base < size * 0.04),
    s,
  );
  if (!rear) return;
  const front = tiltedRing(
    points.filter((p, i) => {
      const d = end - projected[i];
      return (
        d > size * 0.1 &&
        d < size * 0.22 &&
        p.clone().sub(s.middle).cross(s.forward).length() > size * 0.42
      );
    }),
    s,
  );
  if (!front) return;
  const { radius, center } = front;
  const line = center.clone().sub(rear.center);
  if (
    line.length() < size * 3 ||
    Math.abs(rear.radius - radius) > radius * 0.01 ||
    Math.abs(2 * radius - s.width) > s.width * 0.14 ||
    Math.abs(2 * radius - s.height) > s.height * 0.14 ||
    [front, rear].some(
      (r) => line.clone().cross(r.normal).length() > radius * 0.01,
    )
  )
    return;
  const forward = line.normalize();
  const distance = (p: Vector3) =>
    p.clone().sub(center).cross(forward).length();
  const lip = points.filter((_, i) => end - projected[i] < size * 0.04);
  if (
    lip.length < 3 ||
    lip.some(
      (p) => distance(p) < radius * 0.55 || distance(p) > radius * 0.85,
    ) ||
    points.some((p) => distance(p) > radius * 1.01)
  )
    return;
  const depth = points.reduce((d, p) => Math.max(d, p.dot(forward)), -Infinity);
  const tip = center
    .clone()
    .addScaledVector(forward, depth - center.dot(forward));
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  return {
    kind: 'correction' as const,
    tip,
    shaft: {
      middle: center,
      forward,
      up,
      right: forward.clone().cross(up),
      width: 2 * radius,
      height: 2 * radius,
    },
  };
}

export function exposedPlanes(
  points: Iterable<Vector3>,
  c: ICandidate,
  sign: number,
): Map<number, Vector3[]> {
  const planes = new Map<number, Vector3[]>();
  for (const p of points) {
    const d = sign * p.y;
    if (d <= sign * c.center[1]) continue;
    const layer = planes.get(d) ?? [];
    layer.push(p);
    planes.set(d, layer);
  }
  return planes;
}

/** Separate the outer rim from any inset before fitting its own center. */
function outerRing(plane: Vector3[], radius: (p: Vector3) => number) {
  const largest = plane.reduce((r, p) => Math.max(r, radius(p)), 0);
  const outer = plane.filter((p) => radius(p) >= largest * 0.98);
  if (outer.length >= 5) return roundRing(outer, Math.PI * 0.85);
}

/** A ridge on a short exposed shaft can tilt the line through its section
 * centers. Use the full buried sleeve only when its collar and recessed
 * muzzle independently describe the same axis. Keep the visible diameter. */
function buriedCollar(
  faces: readonly Face[],
  s: Shaft,
  c: ICandidate,
  sign: number,
) {
  const size = Math.min(s.width, s.height);
  const forward = new Vector3(0, sign, 0);
  if (
    c.reach < size ||
    c.reach > 2 * size ||
    c.hi[1] - c.lo[1] < 3 * Math.max(c.width, c.height) ||
    s.forward.distanceTo(forward) > 0.1
  )
    return;
  const points = [...new Set(faces.flat())];
  const end = sign > 0 ? c.hi[1] : -c.lo[1];
  const base = sign > 0 ? c.lo[1] : -c.hi[1];
  const plane = (d: number) =>
    points.filter((p) => Math.abs(sign * p.y - d) < size * 0.0001);
  const rear = plane(base);
  if (rear.length < 5) return;
  const collar = roundRing(rear, Math.PI * 0.85);
  if (!collar) return;
  const nose = outerRing(plane(end), collar.distance);
  if (
    !nose ||
    nose.radius < size * 0.3 ||
    nose.radius > size * 0.5 ||
    Math.hypot(nose.x - collar.x, nose.z - collar.z) > size * 0.005 ||
    nose.distance(s.middle) > size * 0.08 ||
    points.some((p) => collar.distance(p) > collar.radius * 1.01)
  )
    return;
  const tip = new Vector3(nose.x, sign * end, nose.z);
  const up = new Vector3(0, 0, 1);
  const right = forward.clone().cross(up);
  const sections: ISection[] = [];
  for (const t of [0.2, 0.4, 0.6]) {
    const cut = section(faces, forward, end - (1 - t) * c.reach, right, up);
    if (!cut || Math.hypot(cut.x - sign * nose.x, cut.z - nose.z) > size * 0.08)
      return;
    sections.push(cut);
  }
  const shaft = {
    middle: tip,
    forward,
    up,
    right,
    width: diameter(sections, 'width'),
    height: diameter(sections, 'height'),
  };
  if (recessedFloor(faces, shaft, tip))
    return { kind: 'correction' as const, tip, shaft };
}

/** A conical sleeve lacks a constant diameter. Its end circles can still
 * establish a line independently of the chords left by simplification. */
function narrowingShaft(
  faces: readonly Face[],
  c: ICandidate,
  sign: number,
  slices: readonly ISlice[],
) {
  if (
    !(['width', 'height'] as const).every((k) => {
      const ratio = slices[slices.length - 1][k] / slices[0][k];
      return (
        ratio > 0.55 &&
        ratio < 0.84 &&
        slices.slice(1).every((v, i) => v[k] < slices[i][k])
      );
    })
  )
    return;
  const end = sign > 0 ? c.hi[1] : -c.lo[1];
  const points = new Set(faces.flat());
  const planes = exposedPlanes(points, c, sign);
  // Use the envelope only to separate a rim from its inset. Fit both
  // centers from mesh vertices with independent angular coverage.
  const circle = (plane: Vector3[]) =>
    outerRing(plane, (p) => Math.hypot(p.x - c.center[0], p.z - c.center[2]));
  const nose = circle(planes.get(end) ?? []);
  if (!nose) return;
  const root = [...planes].some(([depth, layer]) => {
    if (depth >= slices[0].d) return false;
    const rear = circle(layer);
    return (
      rear &&
      nose.radius > rear.radius * 0.55 &&
      nose.radius < rear.radius * 0.84 &&
      Math.hypot(rear.x - nose.x, rear.z - nose.z) < nose.radius * 0.02 &&
      // Reject bent or protruding walls even between the sample planes.
      [...points].every((p) => {
        const t = (sign * p.y - depth) / (end - depth);
        return (
          t < 0 ||
          nose.distance(p) <= (rear.radius * (1 - t) + nose.radius * t) * 1.01
        );
      })
    );
  });
  if (
    !root ||
    slices.some(
      (p) =>
        Math.hypot(p.x - nose.x, p.z - nose.z) > nose.radius * 0.4 ||
        Math.min(p.width, p.height) < nose.radius * 1.8 ||
        Math.max(p.width, p.height) > nose.radius * 3.6,
    )
  )
    return;
  const forward = new Vector3(0, sign, 0),
    up = new Vector3(0, 0, 1);
  return {
    middle: new Vector3(nose.x, sign * end, nose.z),
    forward,
    up,
    right: forward.clone().cross(up),
    width: diameter(slices, 'width'),
    height: diameter(slices, 'height'),
  };
}

/** A slotted jacket can leave only one tooth in the nose slice. Require
 * concentric inner and outer walls at both ends, an unobstructed central
 * passage and a lip on both sides of each transverse axis. */
function openTube(
  faces: readonly Face[],
  rings: readonly (ITransverseCircle & {
    readonly depth: number;
    readonly count: number;
  })[],
  s: Shaft,
  end: number,
) {
  const size = Math.min(s.width, s.height);
  const outer = rings.filter((r) => r.radius >= size * 0.3 && r.count >= 5);
  const nose = outer[0];
  if (
    outer.length < 2 ||
    end - nose.depth > size * 0.1 ||
    nose.depth - outer[outer.length - 1].depth < size ||
    nose.distance(s.middle) > size * 0.055 ||
    outer.some((r) => Math.hypot(r.x - nose.x, r.z - nose.z) > size * 0.01)
  )
    return;
  const inner = rings.filter(
    (r) =>
      r.radius >= size * 0.12 &&
      r.radius <= size * 0.22 &&
      r.count >= 4 &&
      Math.hypot(r.x - nose.x, r.z - nose.z) <= size * 0.01,
  );
  const lip = inner[0];
  if (
    !lip ||
    Math.abs(lip.depth - nose.depth) > size * 0.02 ||
    !inner.some(
      (r) =>
        lip.depth - r.depth > size * 0.8 &&
        Math.abs(lip.radius - r.radius) < lip.radius * 0.03,
    )
  )
    return;
  const tip = new Vector3(nose.x, s.forward.y * end, nose.z);
  const ray = new Ray(tip.clone(), s.forward.clone().negate());
  const hit = (offset: Vector3, scale: number) => {
    ray.origin
      .copy(tip)
      .addScaledVector(s.forward, size * 0.1)
      .addScaledVector(offset, size * scale);
    return firstHit(ray, faces) - size * 0.1;
  };
  if (hit(s.right, 0) < size * 0.8) return;
  for (const axis of [s.right, s.up])
    for (const sign of [-1, 1])
      if (
        hit(axis, sign * 0.05) < size * 0.8 ||
        hit(axis, sign * 0.3) > size * 0.15
      )
        return;
  return { kind: 'bore' as const, tip, shaft: { ...s, middle: tip } };
}

/** A chord across a missing sector can displace the center of a projected
 * muzzle. Correct it only when circles on three separate planes agree.
 * A partial bevel can instead corroborate an independently measured bore. */
function ringProfile(
  faces: readonly Face[],
  s: Shaft,
  c: ICandidate,
  sign: number,
) {
  const forward = new Vector3(0, sign, 0);
  if (
    !singleShell(c) ||
    c.reach < Math.max(c.width, c.height) * 2 ||
    s.forward.distanceTo(forward) > 0.04
  )
    return;
  const points = [...new Set(faces.flat())];
  const end = sign > 0 ? c.hi[1] : -c.lo[1];
  const up = new Vector3(0, 0, 1);
  const frame = { forward, up, right: forward.clone().cross(up) };
  const planes = exposedPlanes(points, c, sign);
  const size = Math.min(s.width, s.height);
  const short = c.reach < Math.max(c.width, c.height) * 3;
  const layers = [...planes].sort(([a], [b]) => b - a);
  const rings = layers.flatMap(([depth, layer]) => {
    const circle = roundRing(layer, Math.PI * 0.85);
    return circle &&
      circle.radius >= size * (short ? 0.12 : 0.3) &&
      circle.radius <= size * 0.65
      ? [{ ...circle, depth, count: layer.length }]
      : [];
  });
  if (short) return openTube(faces, rings, { ...s, ...frame }, end);
  const nose = rings[0];
  if (
    rings.length >= 3 &&
    rings.filter((r) => r.count >= 4).length >= 2 &&
    end - nose.depth < size * 0.3 &&
    nose.depth - rings[rings.length - 1].depth > size &&
    nose.distance(s.middle) < size * 0.055 &&
    rings.every((r) => Math.hypot(r.x - nose.x, r.z - nose.z) < size * 0.01)
  ) {
    const tip = new Vector3(nose.x, sign * end, nose.z);
    return {
      kind: 'correction' as const,
      tip,
      shaft: { ...s, ...frame, middle: tip },
    };
  }
  // With only a few bevel vertices left, require an independently
  // matching rear ring and containment of the entire shaft.
  const lip = planes.get(end);
  if (!lip || lip.length > 3 || layers.length < 2) return;
  const [plane, rim] = layers[1];
  if (rim.length < 4) return;
  const front = roundRing(rim, Math.PI * 0.85);
  if (!front) return;
  const { x, z, radius, distance } = front;
  const diameter = 2 * radius;
  if (
    end - plane > radius * 0.5 ||
    end - plane < radius * 0.1 ||
    Math.min(s.width, s.height) < diameter * 0.8 ||
    distance(s.middle) > radius * 0.25 ||
    points.some((p) => distance(p) > radius * 1.01) ||
    lip.some((p) => distance(p) < radius * 0.55 || distance(p) > radius * 0.85)
  )
    return;
  const base = sign > 0 ? c.lo[1] : -c.hi[1];
  const rear = points.filter(
    (p) =>
      sign * p.y === base && Math.abs(distance(p) - radius) <= radius * 0.01,
  );
  // The same four corners at both ends also fit a circle exactly.
  if (
    rim.length === 4 &&
    rear.every((p) =>
      rim.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < radius * 0.02),
    )
  )
    return;
  const root = roundRing(rear, Math.PI * 1.1);
  if (
    !root ||
    Math.abs(root.radius - radius) > radius * 0.01 ||
    Math.hypot(root.x - x, root.z - z) > radius * 0.01
  )
    return;
  return {
    kind: 'support' as const,
    tip: new Vector3(x, sign * end, z),
    shaft: { ...s, ...frame, width: diameter, height: diameter },
  };
}

/** Simplification can fill an axial bore or leave one vertex of its lip.
 * Measure the flat end itself, never the stray vertex or the overall box.
 * A round, filled cap is corroboration only, not evidence of a bore. */
function cappedShaft(
  faces: readonly Face[],
  s: Shaft,
  c: ICandidate,
  sign: number,
) {
  const forward = new Vector3(0, sign, 0);
  if (s.forward.distanceTo(forward) > 0.04) return;
  const size = Math.min(s.width, s.height);
  const end = sign > 0 ? c.hi[1] : -c.lo[1];
  const planes = new Map<number, Set<Vector3>>();
  let depth = -Infinity;
  for (const face of faces)
    for (const p of face) {
      const d = sign * p.y;
      if (end - d > size * 0.16) continue;
      const samples = planes.get(d) ?? new Set<Vector3>();
      samples.add(p);
      planes.set(d, samples);
      if (samples.size >= 5) depth = Math.max(depth, d);
    }
  if (!Number.isFinite(depth)) return;
  const up = new Vector3(0, 0, 1),
    right = forward.clone().cross(up);
  const rim = section(faces, forward, depth - size * 0.00001, right, up);
  if (!rim) return;
  const { width, height } = rim;
  const tip = new Vector3(sign * rim.x, sign * depth, rim.z);
  if (
    Math.abs(width - s.width) > s.width * 0.25 ||
    Math.abs(height - s.height) > s.height * 0.25 ||
    tip.clone().sub(s.middle).cross(s.forward).length() > size * 0.1
  )
    return;
  // A tessellated rectangle has coplanar samples too, but its corners
  // extend far outside the ellipse. Reject missing sectors and holes.
  let outer = 0;
  for (const p of planes.get(depth)!) {
    const r = rimRadius(rim, sign * p.x, p.z);
    if (r > MAX_RIM_RADIUS) return;
    if (r > 0.85) outer++;
  }
  if (outer < 5) return;
  const ray = new Ray(new Vector3(), forward.clone().negate());
  for (let i = 0; i <= 8; i++) {
    const angle = (i * Math.PI) / 4;
    ray.origin.copy(tip).addScaledVector(forward, size * 0.2);
    if (i)
      ray.origin
        .addScaledVector(right, width * 0.32 * Math.cos(angle))
        .addScaledVector(up, height * 0.32 * Math.sin(angle));
    if (firstHit(ray, faces) > size * 0.201) return;
  }
  return { tip, shaft: { ...s, forward, up, right, width, height } };
}

/** Recheck the actual surviving support along the measured axis. An angled
 * barrel's root can be well away from the center of its projected box. */
function contact(
  mesh: IStripMesh,
  c: ICandidate,
  s: Shaft,
  tip: Vector3,
  faces: readonly Face[],
) {
  const { forward, width, height } = s;
  const size = Math.min(width, height);
  const plane = (tip.y - c.center[1]) / forward.y;
  if (!(plane > 0)) return;
  if (c.kind === 'trim') {
    if (!c.ring) return;
    const base = tip.clone().addScaledVector(forward, -plane);
    const root = section(
      faces,
      new Vector3(0, 1, 0),
      base.y,
      new Vector3(1, 0, 0),
      new Vector3(0, 0, 1),
    );
    if (
      !root ||
      Math.hypot(root.x - base.x, root.z - base.z) > size * 0.2 ||
      Math.hypot(root.x - c.center[0], root.z - c.center[2]) > size * 0.2
    )
      return;
    return plane;
  }
  if (
    c.support === undefined ||
    c.support === c.shell ||
    c.support === c.insert ||
    c.fittings?.includes(c.support) ||
    !mesh.shells[c.support]
  )
    return;
  const ray = new Ray(tip, forward.clone().negate());
  const hit = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    d = new Vector3();
  let reach = Infinity;
  for (const f of mesh.shells[c.support].triangles) {
    const p = (i: number) => 3 * mesh.indices[3 * f + i];
    if (
      ray.intersectTriangle(
        a.fromArray(mesh.positions, p(0)),
        b.fromArray(mesh.positions, p(1)),
        d.fromArray(mesh.positions, p(2)),
        false,
        hit,
      )
    )
      reach = Math.min(reach, hit.distanceTo(tip));
  }
  if (Math.abs(reach - plane) > size * 0.3) return;
  // A center ray can see a narrow post inside a disconnected hollow tube.
  if (!crosses(shellTree(mesh, c.shell), shellTree(mesh, c.support))) return;
  return reach;
}

/** A lined shaft can still have a fully exposed jacket. Keep the
 * corroborating measurement on the outer metal only when the liner
 * terminates behind the last full diameter and shares its backing. */
function behindLip(
  mesh: IStripMesh,
  c: ICandidate,
  sign: number,
  s: Shaft,
): boolean {
  if (c.insert === undefined) return true;
  const inner = mesh.shells[c.insert];
  if (
    !inner ||
    c.support === undefined ||
    !mesh.shells[c.support] ||
    c.insert === c.shell ||
    c.insert === c.support ||
    !inner.lo.every((v, i) => v > c.lo[i] && inner.hi[i] < c.hi[i]) ||
    shellTip(mesh.shells[c.shell], sign) - shellTip(inner, sign) <
      Math.max(s.width, s.height) ||
    inner.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return false;
  const tree = shellTree(mesh, c.insert);
  return (
    crosses(tree, shellTree(mesh, c.shell)) &&
    crosses(tree, shellTree(mesh, c.support))
  );
}

/** Use the same support ray for a shaft measured from a keyed cross section
 * and one fitted through the centers of multiple sections. */
export function seatedBarrel(
  mesh: IStripMesh,
  c: ICandidate,
  faces: readonly Face[],
  shaft: IBarrelShaft,
  tip: Vector3,
): IBarrelAxis | undefined {
  const reach = contact(mesh, c, shaft, tip, faces);
  if (reach && Number.isFinite(reach)) return observation(shaft, tip, reach);
}

function measure(
  mesh: IStripMesh,
  c: ICandidate,
  sign: number,
  purpose: 'removal' | 'support' | 'retained' | 'inset',
): IBarrelAxis | undefined {
  if (
    !mesh.shells[c.shell] ||
    Math.abs(sign) !== 1 ||
    c.openings ||
    c.twin ||
    !(c.reach > 0) ||
    !Number.isFinite(c.reach) ||
    Math.abs((sign > 0 ? c.hi[1] : -c.lo[1]) - sign * c.center[1] - c.reach) >
      c.reach * 0.001
  )
    return;
  const support = purpose === 'support';
  const faces =
    purpose === 'retained'
      ? selectedFaces(mesh, c, sign, c.center[1])
      : barrelFaces(mesh, c, sign);
  if (
    purpose === 'removal' &&
    sign === 1 &&
    c.kind === 'trim' &&
    c.ring &&
    c.reach >= 2 * Math.max(c.width, c.height)
  ) {
    const front = shaft(faces, c, sign, 'collar');
    const lip = front && raisedCollarLip(faces, front);
    if (lip && muzzle(faces, lip.shaft, false, lip.tip))
      return seatedBarrel(mesh, c, faces, lip.shaft, lip.tip);
  }
  const fitted = shaft(faces, c, sign);
  if (!fitted) return;
  if (purpose === 'inset') {
    const tip = insetCenter(faces, fitted, c);
    if (!tip || !muzzle(faces, fitted, false, tip)) return;
    return seatedBarrel(mesh, c, faces, fitted, tip);
  }
  if (support && c.kind !== 'shell') return;
  const short = support && c.reach < 2 * Math.max(fitted.width, fitted.height);
  const plug = short && singleShell(c) ? plugLip(faces, fitted, c) : undefined;
  if (short && !plug) return;
  const profile = ringProfile(faces, fitted, c, sign);
  if (profile?.kind === 'support' && !support) return;
  const cap = support
    ? (plug ??
      (profile?.kind === 'support'
        ? profile
        : cappedShaft(faces, fitted, c, sign)))
    : undefined;
  let s = support ? (cap?.shaft ?? shaft(faces, c, sign, 'taper')) : fitted;
  let tip = cap?.tip ?? (s && muzzle(faces, s, support));
  if (
    !tip &&
    c.kind === 'shell' &&
    !c.fittings?.length &&
    purpose !== 'retained'
  ) {
    const lip =
      (c.insert === undefined
        ? narrowLip(faces, fitted, c, sign, support)
        : undefined) ??
      (support ? flutedLip(faces, fitted, c, sign) : undefined);
    if (lip && behindLip(mesh, c, sign, lip.shaft)) {
      s = lip.shaft;
      tip = lip.tip;
    }
  }
  if (!s) return;
  if (
    !support &&
    profile?.kind === 'bore' &&
    (!tip || tip.distanceTo(profile.tip) > Math.min(s.width, s.height) * 0.055)
  ) {
    s = profile.shaft;
    tip = profile.tip;
  }
  if (!tip) return;
  let reach = contact(mesh, c, s, tip, faces);
  if (!reach || !Number.isFinite(reach)) return;
  const correction =
    profile ??
    (!support && singleShell(c)
      ? (recessedBore(faces, s, tip) ??
        tiltedBevel(faces, s, c) ??
        buriedCollar(faces, s, c, sign))
      : undefined);
  if (
    !support &&
    correction?.kind === 'correction' &&
    muzzle(faces, correction.shaft, false, correction.tip)
  ) {
    const corrected = contact(mesh, c, correction.shaft, correction.tip, faces);
    if (corrected && Number.isFinite(corrected)) {
      s = correction.shaft;
      tip = correction.tip;
      reach = corrected;
    }
  }
  return observation(s, tip, reach);
}

function observation(s: Shaft, tip: Vector3, reach: number): IBarrelAxis {
  return {
    frame: {
      origin: tip.toArray(),
      forward: s.forward.toArray(),
      up: s.up.toArray(),
      scale: 1,
    },
    width: s.width,
    height: s.height,
    reach,
  };
}

export function barrelAxis(
  mesh: IStripMesh,
  candidate: ICandidate,
  sign: number,
): IBarrelAxis | undefined {
  return measure(mesh, candidate, sign, 'removal');
}

/** The bevel of a short, recessed lens may lose a sector during reduction.
 * Locate its center from the full shaft only if the nose stays centered,
 * the face is intact all around, and muzzle() still detects relief there. */
function insetCenter(faces: readonly Face[], s: Shaft, c: ICandidate) {
  const { forward, right, up, middle, width, height } = s;
  const size = Math.min(width, height);
  if (
    !singleShell(c) ||
    c.reach > size * 0.4 ||
    c.hi[1] - c.lo[1] < size * 2.5 ||
    Math.max(width, height) > size * 1.1
  )
    return;
  let end = -Infinity;
  for (const face of faces)
    for (const p of face) end = Math.max(end, p.dot(forward));
  const tip = middle
    .clone()
    .addScaledVector(forward, end - middle.dot(forward));
  for (const d of [0.15, 0.5, 1.5]) {
    const cut = section(faces, forward, end - d * size, right, up);
    if (
      !cut ||
      Math.abs(cut.width - width) > width * 0.1 ||
      Math.abs(cut.height - height) > height * 0.1 ||
      Math.hypot(cut.x - tip.dot(right), cut.z - tip.dot(up)) > size * 0.035
    )
      return;
  }
  const probe = boreProbe(faces, s, tip);
  if (probe(0, 0) > size * 0.1) return;
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * i) / 4;
    if (probe(0.35 * Math.cos(a), 0.35 * Math.sin(a)) > size * 0.1) return;
  }
  return tip;
}

/** Only for complete, mirrored banks of lenses in deep armor wells. */
export function insetLensAxis(
  mesh: IStripMesh,
  c: ICandidate,
): IBarrelAxis | undefined {
  return measure(mesh, c, 1, 'inset');
}

/** Observe an intact, helmet-painted front lens for a preview only.
 * The whole exposed end must be helmet paint, including any triangle
 * crossing the collar. Never return faces or authorize a strip edit. */
export function retainedLensAxis(
  mesh: IStripMesh,
  candidate: ICandidate,
): IBarrelAxis | undefined {
  if (singleShell(candidate)) return measure(mesh, candidate, 1, 'retained');
}

/** Board-only corroboration. The studio model must independently resolve
 * a real muzzle before the caller can compare this observation with it. */
export function barrelSupport(
  mesh: IStripMesh,
  candidate: ICandidate,
  sign: number,
): IBarrelAxis | undefined {
  return measure(mesh, candidate, sign, 'support');
}
