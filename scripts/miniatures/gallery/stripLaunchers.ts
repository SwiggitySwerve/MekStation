/**
 * A plate must have the launcher's actual number of distinct wells. Looking
 * along the plate's dominant face normal distinguishes a recessed missile
 * tube from a plain rectangle of the same size and paint.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Quaternion, Vector3 } from 'three';

import {
  rasterize,
  type IDepthBuffer,
} from '@/components/gameplay/tabletop/miniatureRendering/depthBuffer';

import type { ILauncherOutline } from './launcherOutline';
import type { IProtrusion, ISlicePiece } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { confirmsRaisedRim } from './stripRaisedRim';
import { span as shellSpan } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** A raised rack can be part of the hull. Look for a rim enclosing exactly
 * the stock number of compact, equally sized tube ends. Move the plane back
 * until those ends join the rim as one plate, before reaching the housing. */
export function fusedLauncher(
  rim: ISlicePiece,
  layer: readonly ISlicePiece[],
  expected: ReadonlySet<number>,
  sign: number,
  pitch: number,
  atDepth: (depth: number) => ISlicePiece[],
): IProtrusion | undefined {
  const { lo, hi, shell } = rim;
  const w = hi[0] - lo[0],
    h = hi[2] - lo[2];
  if (
    Math.min(w, h) < 2 * pitch ||
    Math.max(w, h) > 22 * pitch ||
    hi[1] - lo[1] > Math.min(w, h) * 0.45
  )
    return;
  const enclosed = (p: ISlicePiece) =>
    p.shell === shell &&
    p.lo[0] > lo[0] &&
    p.hi[0] < hi[0] &&
    p.lo[2] > lo[2] &&
    p.hi[2] < hi[2];
  const tubes = layer.filter(enclosed);
  if (tubes.length < 4 || !expected.has(tubes.length)) return;
  const tip = (p: ISlicePiece) => (sign > 0 ? p.hi[1] : -p.lo[1]);
  const diameters: number[] = [];
  let area = 0;
  for (const tube of tubes) {
    const dx = tube.hi[0] - tube.lo[0],
      dz = tube.hi[2] - tube.lo[2];
    const small = Math.min(dx, dz),
      large = Math.max(dx, dz);
    if (
      tube.protected ||
      small < 0.65 * large ||
      Math.abs(tip(tube) - tip(rim)) > large * 0.33
    )
      return;
    diameters.push(large);
    area += dx * dz;
  }
  if (
    area < w * h * 0.15 ||
    Math.min(...diameters) < Math.max(...diameters) * 0.65
  )
    return;
  const depth = sign > 0 ? lo[1] : -hi[1];
  const reach = Math.max(tip(rim), ...tubes.map(tip));
  for (let i = 8; i >= 1; i--) {
    const d = depth - (i * pitch) / 8;
    const parts = atDepth(d);
    const plate = parts.find(
      (p) =>
        p.shell === shell &&
        !p.protected &&
        p.crossings >= 3 &&
        Math.abs(tip(p) - reach) < pitch * 0.02 &&
        [0, 2].every(
          (a) =>
            Math.abs(p.lo[a] - lo[a]) < pitch * 0.3 &&
            Math.abs(p.hi[a] - hi[a]) < pitch * 0.3 &&
            p.ring.hi[a] - p.ring.lo[a] > (hi[a] - lo[a]) * 0.8,
        ) &&
        !parts.some((n) => n !== p && enclosed(n)),
    );
    if (plate)
      return {
        kind: 'trim',
        shell,
        lo: plate.lo,
        hi: plate.hi,
        ring: plate.ring,
        openings: tubes.length,
      };
  }
}

/** A flood on one depth slice. The first pixel uniquely identifies the
 * region at this depth. A later, shallower slice may contain it entirely. */
function recesses(
  view: IDepthBuffer,
  threshold: number,
  visit: (pixels: readonly number[], width: number, height: number) => void,
): void {
  const { depth, width, height } = view;
  const seen = new Uint8Array(depth.length);
  const pixels: number[] = [];
  for (let i = 0; i < depth.length; i++) {
    if (seen[i] || depth[i] >= threshold) continue;
    pixels.length = 0;
    pixels.push(i);
    seen[i] = 1;
    let minX = width,
      maxX = 0,
      minY = height,
      maxY = 0;
    for (let k = 0; k < pixels.length; k++) {
      const index = pixels[k];
      const x = index % width,
        y = Math.floor(index / width);
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minY = Math.min(y, minY);
      maxY = Math.max(y, maxY);
      for (const j of [index - 1, index + 1, index - width, index + width]) {
        if (j < 0 || j >= depth.length || seen[j] || depth[j] >= threshold)
          continue;
        seen[j] = 1;
        pixels.push(j);
      }
    }
    if (!minX || !minY || maxX === width - 1 || maxY === height - 1) continue;
    visit(pixels, maxX - minX + 1, maxY - minY + 1);
  }
}

function wellCount(view: IDepthBuffer, threshold: number): number {
  const sizes: number[] = [];
  recesses(view, threshold, (pixels, w, h) => {
    const size = pixels.length;
    // Exclude sampling pinholes, hairline vents and long engraved grooves.
    if (
      size >= 12 &&
      Math.min(w, h) >= 0.4 * Math.max(w, h) &&
      size >= w * h * 0.46
    )
      sizes.push(size);
  });
  return Math.min(...sizes) > Math.max(...sizes) * 0.32 ? sizes.length : 0;
}

/** A raised bank can end entirely in front of the surrounding wells.
 * Follow each blind recess from its floor toward its rim. Once two
 * regions merge, the shared opening cannot count as a third tube. */
function tieredWells(view: IDepthBuffer, span: number) {
  const owner = new Int32Array(view.depth.length);
  const holes: {
    slices: number;
    diameter: number;
    x: number;
    y: number;
    radius: number;
    recess: number;
    bottom: number;
  }[] = [];
  let front = -Infinity;
  for (const z of view.depth) front = Math.max(front, z);
  for (let i = 24; i >= 1; i--) {
    recesses(view, front - (i * span) / 100, (pixels, w, h) => {
      if (
        pixels.length < 12 ||
        pixels.some((p) => !Number.isFinite(view.depth[p]))
      )
        return;
      let id = 0;
      for (const p of pixels) {
        if (!owner[p]) continue;
        if (id && owner[p] !== id) return;
        id = owner[p];
      }
      if (!id) {
        id = holes.push({
          slices: 0,
          diameter: 0,
          x: 0,
          y: 0,
          radius: 0,
          recess: 0,
          bottom: i / 100,
        });
        owner[pixels[0]] = id;
      }
      const hole = holes[id - 1];
      // A low-poly mouth may narrow to a triangle at the surface.
      // Require a compact cross section at two independent depths.
      if (
        Math.min(w, h) >= Math.max(w, h) / 3 &&
        pixels.length >= w * h * 0.45
      ) {
        hole.slices++;
        let x = 0,
          y = 0;
        for (const p of pixels) {
          x += p % view.width;
          y += Math.floor(p / view.width);
        }
        hole.x = view.x + (x / pixels.length + 0.5) / view.density;
        hole.y = view.y + (y / pixels.length + 0.5) / view.density;
        hole.radius = Math.sqrt(pixels.length / Math.PI) / view.density;
        hole.recess = i / 100;
      }
      hole.diameter = (w + h) / 2;
    });
  }
  if (!holes.length || holes.some((h) => h.slices < 2)) return [];
  const diameters = holes.map((h) => h.diameter);
  return Math.min(...diameters) ** 2 > Math.max(...diameters) ** 2 * 0.32
    ? holes
    : [];
}

/** Keep the projection local. Unreferenced points of the full body would
 * otherwise enlarge each small emitter's depth map to the entire chassis. */
export function launcherPositions(
  mesh: IStripMesh,
  shell: number,
): Float32Array {
  const triangles = mesh.shells[shell].triangles;
  const positions = new Float32Array(triangles.length * 9);
  for (const [i, t] of triangles.entries()) {
    for (let c = 0; c < 3; c++) {
      const v = mesh.indices[t * 3 + c] * 3;
      positions.set(mesh.positions.subarray(v, v + 3), i * 9 + c * 3);
    }
  }
  return positions;
}

interface IFaceGroup {
  readonly normal: Vector3;
  readonly point: Vector3;
  area: number;
}

/** For the well-count projection, group parallel faces by orientation.
 * To measure a lip, separate the parallel floors from the front plane
 * using signed distances relative to this shell (independent of pose). */
export function launcherFace(
  positions: Float32Array,
  sign: number,
  lip?: {
    readonly center: Vector3;
    readonly span: number;
    readonly parallelTo?: Vector3;
  },
): Pick<IFaceGroup, 'normal' | 'point'> | undefined {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  const sums = new Map<string, IFaceGroup>();
  let best: IFaceGroup | undefined;
  for (let i = 0; i < positions.length; i += 9) {
    a.fromArray(positions, i);
    const n = b
      .fromArray(positions, i + 3)
      .sub(a)
      .cross(c.fromArray(positions, i + 6).sub(a));
    const area = n.length();
    if (!area || sign * n.y < 0.65 * area) continue;
    let key = n
      .toArray()
      .map((v) => Math.round(((lip ? 100 : 10) * v) / area))
      .join(',');
    if (lip) {
      const distance = (n.dot(a) - n.dot(lip.center)) / area;
      key += ',' + Math.round(distance / (lip.span * 0.005));
    }
    const sum = sums.get(key) ?? {
      normal: new Vector3(),
      point: new Vector3(),
      area: 0,
    };
    sum.normal.add(n);
    sum.point.addScaledVector(a, area);
    sum.area += area;
    sums.set(key, sum);
    if (!best || sum.normal.lengthSq() > best.normal.lengthSq()) best = sum;
  }
  // A slanted chamfer can have more area than the lip. When a separate
  // well floor supplies the axis, rank complete parallel patches only.
  if (best && lip?.parallelTo) {
    const axis = lip.parallelTo;
    const aligned = ({ normal }: IFaceGroup) =>
      normal.dot(axis) >= 0.9999 * normal.length();
    if (!aligned(best)) {
      best = undefined;
      for (const group of sums.values())
        if (
          aligned(group) &&
          (!best || group.normal.lengthSq() > best.normal.lengthSq())
        )
          best = group;
    }
  }
  if (best)
    return {
      normal: best.normal.normalize(),
      point: best.point.divideScalar(best.area),
    };
}

function projectedWells(view: IDepthBuffer, span: number): number {
  // Sloped launcher plates put each row at a different depth. Measure
  // recesses from that row's lip, preserving the empty background.
  for (let i = 0; i < view.depth.length; i += view.width) {
    const row = view.depth.subarray(i, i + view.width);
    const lip = Math.max(...row);
    if (Number.isFinite(lip))
      for (let x = 0; x < row.length; x++) row[x] -= lip;
  }
  return Math.max(
    ...[0.01, 0.02, 0.04, 0.08, 0.15].map((d) => wellCount(view, -d * span)),
  );
}

/** A shell in the camera's frame. The private vertex copy can be turned
 * once to look along the bores, then the inverse restores world positions. */
function projection(positions: Float32Array, sign: number, span: number) {
  const normals = new Float32Array(positions.length);
  const indices = new Uint32Array(positions.length / 3);
  for (let i = 0; i < indices.length; i++) {
    normals[i * 3 + 1] = sign;
    indices[i] = i;
  }
  const project = (pixels: number) =>
    rasterize([{ positions, indices, normals }], pixels / span, [0, sign, 0]);
  function turn(axis: Vector3) {
    const rotation = new Quaternion().setFromUnitVectors(
      axis,
      new Vector3(0, sign, 0),
    );
    const point = new Vector3();
    let front = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      point
        .fromArray(positions, i)
        .applyQuaternion(rotation)
        .toArray(positions, i);
      front = Math.max(front, point.y * sign);
    }
    return { inverse: rotation.invert(), front };
  }
  return { project, turn };
}

interface IRaisedWells {
  readonly normal: Vector3;
  readonly wells: readonly {
    readonly point: Vector3;
    readonly radius: number;
  }[];
  readonly face: number;
  readonly floor: number;
}

/** Find the main plane of a stepped rack. Each measured mouth must have
 * a unique match at a second resolution before we use its coordinates. */
export function raisedWells(
  positions: Float32Array,
  sign: number,
  span: number,
  expected: number,
): IRaisedWells | undefined {
  if (!Number.isInteger(expected) || expected < 6 || !(span > 0)) return;
  const normal = launcherFace(positions, sign)?.normal;
  if (!normal) return;
  const { project, turn } = projection(positions.slice(), sign, span);
  const { inverse, front } = turn(normal);
  const low = tieredWells(project(96), span);
  if (low.length !== expected) return;
  const high = tieredWells(project(128), span);
  if (high.length !== expected) return;
  const lips = high.map((h) => h.recess).sort((a, b) => a - b);
  const median = lips[Math.floor(lips.length / 2)];
  if (
    lips.at(-1)! - lips[0] <= 0.04 ||
    lips.filter((d) => Math.abs(d - median) <= 0.02).length < (expected * 2) / 3
  )
    return;
  const wells = [];
  for (const { x, y, radius, recess } of high) {
    const match = low.findIndex(
      (q) => Math.hypot(q.x - x, q.y - y) <= Math.min(q.radius, radius) * 0.1,
    );
    if (match < 0) return;
    low.splice(match, 1);
    wells.push({
      point: new Vector3(
        x,
        sign * (front - recess * span),
        -sign * y,
      ).applyQuaternion(inverse),
      radius,
    });
  }
  // Each recess was still closed at its final sample, one step inside
  // the rim. Use the next plane out as the common face of the new insert.
  return {
    normal,
    wells,
    face: front - (median - 0.01) * span,
    floor: front - Math.max(...high.map((h) => h.bottom)) * span,
  };
}

/** A bank of genuine wells can be molded into the entire torso. Require
 * a separate, larger carrier. An overhanging side pod can have just one
 * contact. Deep cassettes need a case extending beyond all four edges.
 * Any neighboring arm or brace must remain connected without the insert. */
function removableInsert(mesh: IStripMesh, shell: number, deep: boolean) {
  const part = mesh.shells[shell];
  const contacts = new ShellContacts(mesh);
  const touching = contacts.neighbors(shell);
  return touching.some((id) => {
    const carrier = mesh.shells[id];
    if (
      ![0, 2].every((i) => {
        const mid = (part.lo[i] + part.hi[i]) / 2;
        return (
          carrier.lo[i] < mid &&
          carrier.hi[i] > mid &&
          shellSpan(carrier, i) > shellSpan(part, i)
        );
      })
    )
      return false;
    const enclosed = [0, 2].every(
      (i) => carrier.lo[i] < part.lo[i] && carrier.hi[i] > part.hi[i],
    );
    if (deep && !enclosed) return false;
    if (deep || !enclosed) return touching.length === 1;
    return touching.every(
      (other) => other === id || contacts.neighbors(id).includes(other),
    );
  });
}

export function launcherPlate(
  mesh: IStripMesh,
  part: IProtrusion,
  sign: number,
  height: number,
  expected: number,
  lip?: () => ILauncherOutline | undefined,
): boolean {
  const { lo, hi, shell } = part;
  const w = hi[0] - lo[0],
    h = hi[2] - lo[2],
    span = Math.max(w, h);
  const triangles = mesh.shells[shell].triangles;
  // Large racks can run nearly the length of a pod. Only extend the search
  // for narrow inserts and sample them finely enough to separate each well.
  const long = span > 0.3 * height;
  const deep = hi[1] - lo[1] > 1.7 * span;
  if (
    expected < 2 ||
    triangles.length < expected * 6 ||
    span > 0.4 * height ||
    (long && (expected < 15 || Math.min(w, h) > 0.14 * height)) ||
    Math.min(w, h) < height * 0.02 ||
    hi[1] - lo[1] > 1.8 * span
  )
    return false;
  const positions = launcherPositions(mesh, shell);
  const { project, turn } = projection(positions, sign, span);
  const resolution = long ? 192 : 96;
  let count = projectedWells(project(resolution), span);
  const axis = launcherFace(positions, sign)?.normal;
  if (axis) {
    const view = turn(axis);
    if (axis.y * sign < 0.998)
      count = Math.max(count, projectedWells(project(resolution), span));
    if (count > expected && expected >= 4 && !deep && !long && lip) {
      const low = tieredWells(project(96), span);
      if (low.length !== expected) return false;
      const high = tieredWells(project(128), span);
      if (high.length !== expected) return false;
      return (
        confirmsRaisedRim({
          mesh,
          shell,
          sign,
          span,
          expected,
          view,
          low,
          high,
          face: lip(),
        }) && removableInsert(mesh, shell, true)
      );
    }
  }
  // A deep cassette needs positive evidence for every blind well even
  // if the ordinary projection already matches the weapon's nominal count.
  if (!axis || count < 2 || count > expected || expected < 4 || long)
    return !deep && count === expected;
  const tiers = tieredWells(project(96), span).length;
  if (!deep && tiers <= count) return count === expected;
  if (tiers !== expected || tieredWells(project(128), span).length !== expected)
    return false;
  return removableInsert(mesh, shell, deep);
}
