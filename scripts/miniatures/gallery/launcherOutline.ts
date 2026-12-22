/**
 * Recover the artist's lip, in model units, from a shell already accepted
 * by launcherPlate. The pod's support rails and back are not its face.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  capLoops2D,
  liveEdges,
  loopArea,
  pointInLoop,
  traceLoops,
  type Uv2,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  isPodProfile,
  podOffset,
  rimClearance,
  type IPodProfile,
  type IPodRamp,
  type IPodWell,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { IStripMesh } from './stripMesh';

import { launcherFace, launcherPositions, raisedWells } from './stripLaunchers';
import { wellDepths } from './wellDepths';

export interface ILauncherOutline extends Pick<
  IPodProfile,
  | 'centerSeam'
  | 'shieldClearance'
  | 'replacementTopInset'
  | 'boreSlope'
  | 'maxSleeveDepth'
> {
  readonly frame: IFrame;
  readonly width: number;
  readonly height: number;
  /** Counterclockwise [right, up] vertices, without a repeated endpoint. */
  readonly outline: readonly Uv2[];
  readonly ramp?: IPodRamp;
  /** A stepped bank flattened onto the main lip needs visual review. */
  readonly projected?: true;
  readonly wells?: readonly IPodWell[];
}

interface IRing {
  readonly ids: number[];
  readonly area: number;
}

interface ILipPlane {
  readonly center: Vector3;
  readonly normal: Vector3;
  readonly right: Vector3;
  readonly up: Vector3;
  readonly span: number;
}

// Fraction of the shell span. Both samples stay within the lip, and the
// visibility test starts at the deeper of the two.
const CONFIRM_INSET = 0.001;

/** Slice just inside the lip. This separates even a bore that touches the
 * outside at one vertex on the simplified board mesh. Weld coincident
 * intersections across paint seams, never across a missing stretch of rim. */
function section(
  positions: Float32Array,
  { normal, center, right, up, span }: ILipPlane,
  inset?: number,
) {
  const points: Uv2[] = [],
    nodes = new Map<string, number>(),
    edges: [number, number][] = [];
  const cut = span * (inset ?? 0.0001),
    tolerance = span * 0.00001;
  const a = new Vector3(),
    b = new Vector3();
  for (let i = 0; i < positions.length; i += 9) {
    let start = -1,
      end = -1;
    for (let j = 0; j < 3; j++) {
      a.fromArray(positions, i + j * 3).sub(center);
      b.fromArray(positions, i + ((j + 1) % 3) * 3).sub(center);
      const da = a.dot(normal) + cut,
        db = b.dot(normal) + cut;
      if (da >= 0 === db >= 0) continue;
      a.lerp(b, da / (da - db));
      const x = a.dot(right),
        z = a.dot(up);
      const key = Math.round(x / tolerance) + ',' + Math.round(z / tolerance);
      let id = nodes.get(key);
      if (id === undefined) {
        id = points.length;
        points.push([x, z]);
        nodes.set(key, id);
      }
      if (da >= 0) start = id;
      else end = id;
    }
    if (start >= 0 && end >= 0) edges.push([start, end]);
  }
  const uv = (i: number) => points[i];
  const boundary = liveEdges(edges).edges;
  // At a shared vertex an internal rail can consume part of the outer
  // trace. On a repeat slice, start at the extreme of the casing.
  const ordered =
    inset === undefined
      ? boundary
      : boundary
          .slice()
          .sort(([a], [b]) => Math.hypot(...uv(b)) - Math.hypot(...uv(a)));
  const rings = traceLoops(ordered, uv)
    .map((ids) => ({ ids, area: loopArea(ids, uv) }))
    .sort((a, b) => a.area - b.area);
  return { uv, rings, points };
}

function distanceToSide([px, pz]: Uv2, [ax, az]: Uv2, [bx, bz]: Uv2) {
  const x = bx - ax,
    z = bz - az,
    length2 = x * x + z * z;
  const t = length2
    ? Math.min(1, Math.max(0, ((px - ax) * x + (pz - az) * z) / length2))
    : 0;
  return Math.hypot(px - ax - t * x, pz - az - t * z);
}

/** Remove triangulation splits along a side. Keep corners on both sides
 * of the edge, including reentrant notches and scalloped tube casings. */
function simplify(
  ids: readonly number[],
  uv: (i: number) => Uv2,
  tolerance: number,
) {
  const loop = ids.slice().reverse();
  let changed = true;
  while (changed && loop.length > 3) {
    changed = false;
    for (let i = loop.length - 1; i >= 0 && loop.length > 3; i--) {
      const previous = uv(loop[(i + loop.length - 1) % loop.length]),
        next = uv(loop[(i + 1) % loop.length]);
      if (distanceToSide(uv(loop[i]), previous, next) <= tolerance) {
        loop.splice(i, 1);
        changed = true;
      }
    }
  }
  return loop;
}

function measureWells(
  rings: readonly IRing[],
  outline: readonly number[],
  uv: (i: number) => Uv2,
  expected: number,
) {
  const largest = rings[rings.length - 1].area;
  if (!(largest > 0)) return;
  const wells = [];
  for (const { ids, area } of rings) {
    if (area < largest * 0.32) continue;
    let x = 0,
      z = 0,
      perimeter = 0;
    for (let i = 0; i < ids.length; i++) {
      const [a, b] = uv(ids[i]),
        [c, d] = uv(ids[(i + 1) % ids.length]);
      const cross = a * d - b * c;
      x += (a + c) * cross;
      z += (b + d) * cross;
      perimeter += Math.hypot(a - c, b - d);
    }
    x /= 6 * area;
    z /= 6 * area;
    if (
      4 * Math.PI * area < 0.4 * perimeter ** 2 ||
      !pointInLoop([x, z], outline, uv)
    )
      return;
    wells.push({ x, z, radius: Math.sqrt(area / Math.PI) });
  }
  if (wells.length !== expected) return;
  // Board simplification can squash a circular mouth into a triangle.
  // Its equivalent-area circle must still clear the rim and its neighbors.
  for (const well of wells) {
    const { x, z } = well;
    let clearance = Infinity;
    for (let i = 0; i < outline.length; i++)
      clearance = Math.min(
        clearance,
        distanceToSide(
          [x, z],
          uv(outline[i]),
          uv(outline[(i + 1) % outline.length]),
        ),
      );
    for (const other of wells)
      if (well !== other)
        clearance = Math.min(
          clearance,
          Math.hypot(x - other.x, z - other.z) / 2,
        );
    if (!(clearance > 0)) return;
    well.radius = Math.min(well.radius, 0.99 * clearance);
  }
  return wells;
}

function measureLip(
  { center, normal, right, up, span }: ILipPlane,
  { uv, rings }: Pick<ReturnType<typeof section>, 'uv' | 'rings'>,
  expected: number,
): ILauncherOutline | undefined {
  // Looking along +Y reverses the x/z winding. Only the dominant outside
  // loop may define the face. Two comparable outer loops are ambiguous.
  const outer = rings[0];
  if (!outer || outer.area >= 0 || rings[1]?.area < outer.area * 0.5) return;
  const loop = simplify(outer.ids, uv, span * 0.001);
  if (capLoops2D([loop], uv).length !== loop.length - 2) return;
  const xs = loop.map((i) => uv(i)[0]),
    zs = loop.map((i) => uv(i)[1]);
  const x0 = Math.min(...xs),
    z0 = Math.min(...zs),
    width = Math.max(...xs) - x0,
    height = Math.max(...zs) - z0;
  if (
    !(Math.min(width, height) > span * 0.02) ||
    -outer.area < width * height * 0.15
  )
    return;
  const cx = x0 + width / 2,
    cz = z0 + height / 2;
  const origin = center
    .clone()
    .addScaledVector(right, cx)
    .addScaledVector(up, cz);
  const local = (i: number): Uv2 => [uv(i)[0] - cx, uv(i)[1] - cz];
  const wells = measureWells(rings, loop, local, expected);
  return {
    frame: {
      origin: origin.toArray(),
      forward: normal.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    width,
    height,
    outline: loop.map(local),
    ...(wells ? { wells } : {}),
  };
}

/** A welded rack supplies real edge loops directly. Its hole boundaries
 * wind around the removed disks, opposite to the holes in a cross section. */
export function weldedOutline(
  points: readonly Vector3[],
  rim: readonly number[],
  mouths: readonly (readonly number[])[],
  center: Vector3,
  normal: Vector3,
  span: number,
): ILauncherOutline | undefined {
  const plane = lipPlane(center, normal, span);
  const offset = new Vector3();
  const uv = (i: number): Uv2 => {
    offset.subVectors(points[i], center);
    return [offset.dot(plane.right), offset.dot(plane.up)];
  };
  const rings = [rim.slice(), ...mouths.map((m) => m.slice().reverse())]
    .map((ids) => ({ ids, area: loopArea(ids, uv) }))
    .sort((a, b) => a.area - b.area);
  const lip = measureLip(plane, { uv, rings }, mouths.length);
  if (lip?.wells && isPodProfile(lip)) return lip;
}

/** Flat well floors can have more area than the actual lip. In that case
 * find the dominant parallel surface wholly in front of those floors.
 * Keep the original measured bore axis. */
function frontPlane(
  positions: Float32Array,
  sign: number,
  plane: ILipPlane,
): ILipPlane | undefined {
  const { center, normal, span } = plane;
  const min = center.dot(normal) + span * 0.01;
  const front: number[] = [];
  const v = new Vector3();
  for (let i = 0; i < positions.length; i += 9) {
    if (
      v.fromArray(positions, i).dot(normal) > min &&
      v.fromArray(positions, i + 3).dot(normal) > min &&
      v.fromArray(positions, i + 6).dot(normal) > min
    )
      front.push(...positions.subarray(i, i + 9));
  }
  const face = launcherFace(Float32Array.from(front), sign, {
    center,
    span,
    parallelTo: normal,
  });
  if (!face) return;
  return {
    ...plane,
    center: center
      .clone()
      .addScaledVector(normal, face.point.dot(normal) - center.dot(normal)),
  };
}

function visibleBore(
  positions: Float32Array,
  origin: Vector3,
  normal: Vector3,
) {
  const ray = new Ray(origin, normal);
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  for (let i = 0; i < positions.length; i += 9) {
    if (
      ray.intersectTriangle(
        a.fromArray(positions, i),
        b.fromArray(positions, i + 3),
        c.fromArray(positions, i + 6),
        false,
        hit,
      )
    )
      return false;
  }
  return true;
}

function lipPlane(center: Vector3, normal: Vector3, span: number): ILipPlane {
  const up = new Vector3(0, 0, 1).projectOnPlane(normal).normalize(),
    right = normal.clone().cross(up);
  return { center, normal, right, up, span };
}

/** A single front slice through a stepped launcher can catch only one
 * raised tube. Verify a stable housing just behind the deepest wells,
 * then place its contour on the main lip, retaining measured bore centers. */
function steppedLip(
  mesh: IStripMesh,
  shell: number,
  positions: Float32Array,
  center: Vector3,
  sign: number,
  span: number,
  expected: number,
): ILauncherOutline | undefined {
  const measured = raisedWells(positions, sign, span, expected);
  if (!measured) return;
  const { normal, face, floor, wells } = measured;
  const at = (depth: number) =>
    center.clone().addScaledVector(normal, depth - center.dot(normal));
  const plane = lipPlane(at(face), normal, span);
  const behind = (inset: number) =>
    section(positions, { ...plane, center: at(floor - inset * span) });
  const rim = behind(0.02),
    next = behind(0.03);
  const lip = measureLip(plane, rim, expected),
    check = measureLip(plane, next, expected);
  if (
    !lip ||
    !check ||
    Math.abs(rim.rings[0].area / next.rings[0].area - 1) > 0.05 ||
    Math.abs(lip.width - check.width) > span * 0.02 ||
    Math.abs(lip.height - check.height) > span * 0.02
  )
    return;
  const origin = new Vector3(...lip.frame.origin);
  if (origin.distanceTo(new Vector3(...check.frame.origin)) > span * 0.02)
    return;
  const extensions = wellDepths(mesh, shell, sign, measured, span);
  const local: IPodWell[] = [];
  for (const [i, { point, radius }] of wells.entries()) {
    if (!visibleBore(positions, point, normal)) return;
    const offset = point.clone().sub(origin);
    const x = offset.dot(plane.right),
      z = offset.dot(plane.up);
    const clearance = rimClearance(lip.outline, x, z);
    if (clearance < radius * 0.9) return;
    const extension = extensions?.[i];
    local.push({
      x,
      z,
      radius: Math.min(radius, 0.99 * clearance),
      ...(extension ? { extension } : {}),
    });
  }
  const profile = {
    ...lip,
    wells: local,
    ...(!extensions ? { projected: true as const } : {}),
  };
  if (isPodProfile(profile)) return profile;
}

/** A closed loop behind solid armor is not an opening. Confirm the same
 * bore through both shallow sections, and a clear ray out of the shell. */
function visiblePattern(
  positions: Float32Array,
  plane: ILipPlane,
  lip: ILauncherOutline,
  check: ILauncherOutline,
  inset = CONFIRM_INSET,
) {
  if (!lip.wells || !check.wells || !isPodProfile(lip) || !isPodProfile(check))
    return false;
  const { right, up, normal, span } = plane;
  const delta = new Vector3(...lip.frame.origin).sub(
    new Vector3(...check.frame.origin),
  );
  const dx = delta.dot(right),
    dz = delta.dot(up);
  for (const { x, z, radius } of lip.wells) {
    if (
      !check.wells.some(
        (w) =>
          Math.hypot(x + dx - w.x, z + dz - w.z) <
          0.1 * Math.min(radius, w.radius),
      )
    )
      return false;
    const origin = new Vector3(...lip.frame.origin)
      .addScaledVector(right, x)
      .addScaledVector(up, z)
      .addScaledVector(normal, podOffset(lip.ramp, z) - span * inset);
    if (!visibleBore(positions, origin, normal)) return false;
  }
  return true;
}

/** A lower row can stay vertical while the upper housing follows a sloped
 * chest. Unfold along the horizontal firing axis only for measurement.
 * Require stable openings on both sides of the bend at two depths, then
 * cast every bore against the original, unmodified shell. */
function rampedLip(
  positions: Float32Array,
  { center, normal, span }: ILipPlane,
  sign: number,
  tip: number,
  expected: number,
): ILauncherOutline | undefined {
  if (Math.abs(normal.x) > 0.002 || normal.z < 0.3 || expected < 4) return;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  const flat: number[] = [];
  for (let i = 0; i < positions.length; i += 9) {
    a.fromArray(positions, i);
    // The flat well floors can be larger than the thin outer rim.
    if (sign * (tip - a.y) > span * 0.015) continue;
    const n = b
      .fromArray(positions, i + 3)
      .sub(a)
      .cross(c.fromArray(positions, i + 6).sub(a))
      .normalize();
    if (n.y * sign > 0.9999) flat.push(...positions.subarray(i, i + 9));
  }
  const toe = launcherFace(Float32Array.from(flat), sign, { center, span });
  if (!toe || toe.normal.y * sign < 0.9999) return;
  const grade = normal.z / Math.abs(normal.y);
  const fold = center.z + (sign * (center.y - toe.point.y)) / grade;
  const shift = (z: number) => sign * grade * Math.max(0, z - fold);
  const unfolded = positions.slice();
  for (let i = 1; i < unfolded.length; i += 3)
    unfolded[i] += shift(unfolded[i + 1]);
  const plane = lipPlane(
    center.clone().setY(toe.point.y),
    new Vector3(0, sign, 0),
    span,
  );
  const sample = (inset: number) => {
    const slice = section(unfolded, plane, inset);
    if (slice.rings.filter((r) => r.area > 0).length !== expected) return;
    const lip = measureLip(plane, slice, expected);
    if (!lip?.wells) return;
    const [x, y, z] = lip.frame.origin;
    return {
      ...lip,
      ramp: { grade, bend: fold - z },
      frame: { ...lip.frame, origin: [x, y - shift(z), z] as const },
    };
  };
  // Sample beyond the chamfer, far enough apart for a bore normal to the
  // inclined plate to drift sideways and fail the center agreement test.
  const lip = sample(0.012),
    check = sample(0.018);
  if (lip && check && visiblePattern(positions, plane, lip, check, 0.018))
    return lip;
}

/** Two raised tubes may share a recessed housing. A section across both
 * must show one surrounding cavity, two sleeves and two visible wells.
 * Measure the inside of the housing, not the outer armor border. */
export function sleeveBay(
  positions: Float32Array,
  a: Vector3,
  b: Vector3,
  depth: number,
): ILauncherOutline | undefined {
  const span = a.distanceTo(b);
  const center = a.clone().lerp(b, 0.5);
  const plane = lipPlane(center, new Vector3(0, 1, 0), span);
  const sample = (inset: number) => {
    const { rings, uv } = section(positions, plane, inset);
    const owns = ({ ids }: IRing, p: Vector3) =>
      pointInLoop([p.x - center.x, p.z - center.z], ids, uv);
    const bays = rings.filter((r) => r.area > 0 && owns(r, a) && owns(r, b));
    if (bays.length !== 1) return;
    const bay = bays[0];
    const inside = rings.filter(
      (r) => r !== bay && pointInLoop(uv(r.ids[0]), bay.ids, uv),
    );
    const tubes = inside.filter((r) => r.area < 0);
    const holes = inside.filter((r) => r.area > 0);
    if (inside.length !== 4 || tubes.length !== 2 || holes.length !== 2) return;
    for (const pair of [tubes, holes]) {
      if (
        pair.some((r) => owns(r, a) === owns(r, b)) ||
        owns(pair[0], a) === owns(pair[1], a)
      )
        return;
    }
    const rim = { ids: bay.ids.slice().reverse(), area: -bay.area };
    return measureLip(plane, { uv, rings: [rim, ...holes] }, 2);
  };
  const inset = (depth * 0.1) / span;
  const face = sample(inset);
  const check = sample(2 * inset);
  if (
    face &&
    check &&
    Math.abs(face.width - check.width) < depth * 0.1 &&
    Math.abs(face.height - check.height) < depth * 0.1 &&
    visiblePattern(positions, plane, face, check, 2 * inset)
  )
    return face;
}

export function isNarrowLauncher(
  width: number,
  height: number,
  openings: number,
): boolean {
  return openings >= 4 && Math.max(width, height) > 4 * Math.min(width, height);
}

/** On a long single row, simplifying the mesh can join one bore to a side
 * wall. Keep the first continuous rim as the face, and resolve the missing
 * mouth just inside it. Two matching slices and a ray out of every opening
 * are required, including the one that touched the edge. */
function narrowLip(
  positions: Float32Array,
  center: Vector3,
  sign: number,
  span: number,
  expected: number,
) {
  const normal = launcherFace(positions, sign)?.normal;
  if (!normal) return;
  const point = new Vector3();
  let front = -Infinity;
  for (let i = 0; i < positions.length; i += 3)
    front = Math.max(front, point.fromArray(positions, i).dot(normal));
  const rimPlane = lipPlane(
    center.clone().addScaledVector(normal, front - center.dot(normal)),
    normal,
    span,
  );
  let rim: number | undefined;
  let previous: ILauncherOutline | undefined;
  let confirmed: ILauncherOutline | undefined;
  // Continue past the first match. The last wall may only close deeper in
  // the strip, proving that the apparent tube count was an undercount.
  for (let i = 1; i <= 26; i++) {
    const inset = i * CONFIRM_INSET;
    const slice = section(positions, rimPlane, inset);
    const count = slice.rings.filter((r) => r.area > 0).length;
    if (count > expected) return;
    if (confirmed || count < expected - 1) continue;
    const sample = {
      ...rimPlane,
      center: rimPlane.center.clone().addScaledVector(normal, -inset * span),
    };
    const lip = measureLip(sample, slice, expected);
    if (!lip || Math.max(lip.width, lip.height) < span * 0.9) continue;
    rim ??= front - inset * span;
    if (!lip.wells) continue;
    if (previous && visiblePattern(positions, sample, previous, lip)) {
      const origin = new Vector3(...previous.frame.origin);
      origin.addScaledVector(normal, rim - origin.dot(normal));
      confirmed = {
        ...previous,
        frame: { ...previous.frame, origin: origin.toArray() },
      };
    }
    previous = lip;
  }
  return confirmed;
}

/** On a canted, finned casing the lip and the last fin can meet at
 * a vertex. A decimated bore can also run into the chamfer. Require
 * two complete contours beyond that bevel and a clear ray through
 * every mouth. Keep the depth of the measured lip, not the slice. */
function finnedLip(
  positions: Float32Array,
  plane: ILipPlane,
  expected: number,
) {
  if (
    expected < 6 ||
    plane.normal.z <= 0 ||
    plane.normal.x * plane.center.x <= 0
  )
    return;
  for (const inset of [0.008, 0.018, 0.028]) {
    const deeper = inset + 2 * CONFIRM_INSET;
    const first = section(positions, plane, inset);
    if (
      first.rings.length <= expected + 1 ||
      first.rings.filter((r) => r.area > 0).length !== expected
    )
      continue;
    const second = section(positions, plane, deeper);
    if (
      first.rings.length !== second.rings.length ||
      second.rings.filter((r) => r.area > 0).length !== expected
    )
      continue;
    const lip = measureLip(plane, first, expected);
    const check = measureLip(plane, second, expected);
    if (
      lip &&
      check &&
      lip.height > lip.width &&
      lip.height > plane.span * 0.9 &&
      Math.abs(lip.width - check.width) < lip.width * 0.01 &&
      Math.abs(lip.height - check.height) < lip.height * 0.01 &&
      visiblePattern(positions, plane, lip, check, deeper)
    )
      return lip;
  }
}

/** A long side-mounted launcher can have a rounded nose. A side bevel
 * may dominate the front plane, so look just behind the leading edge
 * along the aggregate bore axis. Both slices must independently show
 * every mouth inside the same closed housing. */
export function legLauncherLip(
  mesh: IStripMesh,
  shell: number,
  expected: number,
): ILauncherOutline | undefined {
  const part = mesh.shells[shell];
  if (!part || part.triangles.some((t) => mesh.protectedFaces.has(t))) return;
  const positions = launcherPositions(mesh, shell);
  const normal = launcherFace(positions, 1)?.normal;
  if (!normal) return;
  const span = Math.max(...part.hi.map((v, i) => v - part.lo[i]));
  const center = new Vector3(...part.lo).lerp(new Vector3(...part.hi), 0.5);
  const p = new Vector3();
  let front = -Infinity;
  for (let i = 0; i < positions.length; i += 3)
    front = Math.max(front, p.fromArray(positions, i).dot(normal));
  center.addScaledVector(normal, front - center.dot(normal));
  const plane = lipPlane(center, normal, span);
  const sample = (inset: number) => {
    const slice = section(positions, plane, inset);
    if (slice.rings.length === expected + 1)
      return measureLip(plane, slice, expected);
  };
  const inset = 0.03;
  const deeper = inset + 2 * CONFIRM_INSET;
  const lip = sample(inset);
  const check = sample(deeper);
  if (lip && check && visiblePattern(positions, plane, lip, check, deeper))
    return lip;
}

/** A shell made of touching tubes can have many internal webs and no
 * single closed outside ring. Measure its envelope on the same section
 * as the separate, closed bore loops. Only callers that have independently
 * corroborated the whole shell as a matching rack may use this fallback. */
export function segmentedLip(
  mesh: IStripMesh,
  shell: number,
  expected: number,
): ILauncherOutline | undefined {
  const part = mesh.shells[shell];
  if (
    !part ||
    expected < 2 ||
    part.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const { lo, hi } = part;
  const span = Math.max(...hi.map((x, i) => x - lo[i]));
  const positions = launcherPositions(mesh, shell);
  const face = launcherFace(positions, 1);
  if (!face || face.normal.y < 0.999) return;
  const plane = lipPlane(
    new Vector3((lo[0] + hi[0]) / 2, hi[1], (lo[2] + hi[2]) / 2),
    new Vector3(0, 1, 0),
    span,
  );
  // Just behind the chamfer the tips become separate recessed
  // openings. The outer envelope follows the common tangent edges.
  const { points, uv, rings } = section(positions, plane, 0.025);
  const mouths = rings.filter((r) => r.area > 0);
  if (
    mouths.length !== expected ||
    mouths[0].area < mouths[expected - 1].area * 0.4
  )
    return;
  const sorted = points
    .map((_, i) => i)
    .sort((a, b) => uv(a)[0] - uv(b)[0] || uv(a)[1] - uv(b)[1]);
  const half = (ids: readonly number[]) => {
    const edge: number[] = [];
    for (const i of ids) {
      const [x, z] = uv(i);
      while (edge.length >= 2) {
        const [a, b] = uv(edge[edge.length - 2]),
          [c, d] = uv(edge[edge.length - 1]);
        if ((c - a) * (z - b) > (d - b) * (x - a)) break;
        edge.pop();
      }
      edge.push(i);
    }
    edge.pop();
    return edge;
  };
  const ids = [...half(sorted), ...half(sorted.toReversed())].reverse();
  if (ids.length < 3) return;
  const lip = measureLip(
    plane,
    { uv, rings: [{ ids, area: loopArea(ids, uv) }, ...mouths] },
    expected,
  );
  if (lip?.wells && isPodProfile(lip)) return lip;
}

export function launcherOutline(
  mesh: IStripMesh,
  shell: number,
  sign: number,
  expected: number,
): ILauncherOutline | undefined {
  const part = mesh.shells[shell];
  if (
    !part ||
    Math.abs(sign) !== 1 ||
    !Number.isInteger(expected) ||
    expected < 2 ||
    part.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const { lo, hi } = part;
  const span = Math.max(...hi.map((v, i) => v - lo[i]));
  if (!Number.isFinite(span) || span <= 0) return;
  const center = new Vector3()
    .fromArray(lo)
    .lerp(new Vector3().fromArray(hi), 0.5);
  const positions = launcherPositions(mesh, shell);
  const face = launcherFace(positions, sign, { center, span });
  if (!face) return;
  const { normal, point } = face;
  center.addScaledVector(normal, normal.dot(point) - normal.dot(center));
  const plane = lipPlane(center, normal, span);
  const slice = section(positions, plane);
  const lip = measureLip(plane, slice, expected);
  if (lip?.wells) return lip;
  const ramp = rampedLip(
    positions,
    plane,
    sign,
    sign > 0 ? hi[1] : lo[1],
    expected,
  );
  if (ramp) return ramp;
  const width = hi[0] - lo[0],
    height = hi[2] - lo[2];
  if (isNarrowLauncher(width, height, expected)) {
    const narrow = narrowLip(
      positions,
      center,
      sign,
      Math.max(width, height),
      expected,
    );
    if (narrow) return narrow;
  }
  if (!lip) return finnedLip(positions, plane, expected);
  if (lip.width * lip.height < (width * height) / 2) {
    const stepped = steppedLip(
      mesh,
      shell,
      positions,
      center,
      sign,
      Math.max(width, height),
      expected,
    );
    if (stepped) return stepped;
  }
  const count = slice.rings.filter((r) => r.area > 0).length;
  if (count >= expected) return lip;

  // A slightly uneven lip may join a bore to the outside at the original
  // slice. Re-measure the entire contour just inside the same face.
  const retry = count ? plane : frontPlane(positions, sign, plane);
  if (!retry) return lip;
  const candidate = measureLip(
    retry,
    section(positions, retry, CONFIRM_INSET / 2),
    expected,
  );
  if (!candidate?.wells) return lip;
  const check = measureLip(
    retry,
    section(positions, retry, CONFIRM_INSET),
    expected,
  );
  return check && visiblePattern(positions, retry, candidate, check)
    ? candidate
    : lip;
}
