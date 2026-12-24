/**
 * Shapes the Cyclops needs beyond the shared ones: plates from an outline,
 * pods from planes, pocketed fronts and parts set onto a sloped face.
 */
import { ShapeUtils, Vector2 } from 'three';

import { facing, prism } from '../concave';
import {
  add,
  cross,
  dot,
  mul,
  sub,
  weldKey,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { centre, extrude } from '../shapes';
import { hull, lathe, place } from '../solids';

/** Name endings of a part's right and left copy. */
export const SIDES = [' R', ' L'] as const;

export const rect = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

export const octagon = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  c: number,
): Point2[] => [
  [x0 + c, z0],
  [x1 - c, z0],
  [x1, z0 + c],
  [x1, z1 - c],
  [x1 - c, z1],
  [x0 + c, z1],
  [x0, z1 - c],
  [x0, z0 + c],
];

/** Plate with a convex outline [[x, z]] facing +Y: its face at y = thick,
 * chamfered by `bevel`, its base sunk `sink` behind y 0 so that no seam shows
 * on a face that steps or slopes away. */
export function plate(
  outline: readonly Point2[],
  thick = 0.8,
  bevel = 0.45,
  sink = 0.6,
): Mesh {
  return extrude(outline, -sink, thick, bevel);
}

/** A half space n . p <= d. */
export type Plane = readonly [Vec3, number];

/** The point of a plane that has the other two coordinates of `at`. */
export function onPlane([n, d]: Plane, at: Vec3, axis: 0 | 1 | 2): Vec3 {
  const p: [number, number, number] = [at[0], at[1], at[2]];
  p[axis] = 0;
  p[axis] = (d - dot(n, p)) / n[axis];
  return p;
}

/** Corners of the convex solid the planes bound. */
function corners(planes: readonly Plane[]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++)
      for (let k = j + 1; k < planes.length; k++) {
        const [a, b, c] = [planes[i], planes[j], planes[k]];
        const det = dot(a[0], cross(b[0], c[0]));
        if (Math.abs(det) < 1e-6) continue;
        const p = mul(
          add(
            add(mul(cross(b[0], c[0]), a[1]), mul(cross(c[0], a[0]), b[1])),
            mul(cross(a[0], b[0]), c[1]),
          ),
          1 / det,
        );
        if (
          planes.every(([n, d]) => dot(n, p) <= d + 1e-4) &&
          !out.some((q) => Math.hypot(...sub(q, p)) < 1e-3)
        )
          out.push(p);
      }
  return out;
}

/** Convex pod from the planes, cut off behind y = seam, with an inset ring at
 * y = back so that the joint to the hull reads as a panel groove. */
export function pod(
  planes: readonly Plane[],
  back: number,
  seam: number,
): Mesh {
  const front = corners([...planes, [[0, -1, 0], -seam]]);
  const ring = front.filter((p) => Math.abs(p[1] - seam) < 1e-3);
  const [cx, cz] = centre(ring.map(([x, , z]): Point2 => [x, z]));
  return hull([
    ...front,
    ...ring.map(
      ([x, , z]): Vec3 => [cx + (x - cx) * 0.94, back, cz + (z - cz) * 0.94],
    ),
  ]);
}

/** Sink a convex hole into the flat front face (y = front) of a solid, down to
 * y = floor. The result stays one closed shell. */
export function pocketed(
  solid: Mesh,
  front: number,
  hole: readonly Point2[],
  floor: number,
): Mesh {
  const onFront = (t: Mesh[number]): boolean =>
    t.every((p) => Math.abs(p[1] - front) < 1e-3);
  const faces = solid.filter(onFront);
  if (!faces.length) throw Error('pocketed: no front face at y ' + front);
  // The outline of the front face, walked edge by edge.
  const edges = new Map<string, [Vec3, Vec3]>();
  for (const t of faces)
    for (let i = 0; i < 3; i++) {
      const [a, b] = [t[i], t[(i + 1) % 3]];
      if (!edges.delete(`${weldKey(b)}|${weldKey(a)}`))
        edges.set(`${weldKey(a)}|${weldKey(b)}`, [a, b]);
    }
  const next = new Map([...edges.values()].map((e) => [weldKey(e[0]), e]));
  const outline: Point2[] = [];
  const start: string = next.keys().next().value!;
  let at = start;
  do {
    const [from, to] = next.get(at)!;
    outline.push([from[0], from[2]]);
    at = weldKey(to);
  } while (at !== start && outline.length < next.size);
  // A second loop, or two loops through one corner, would be left open.
  if (outline.length !== edges.size)
    throw Error(`pocketed: the front face at y ${front} has no one rim`);

  return closeFront(
    solid.filter((t) => !onFront(t)),
    outline,
    front,
    [hole],
    floor,
  );
}

/** A flat octagonal face keeps the full outline of each rack even on the
 * simplified board mesh. The round tube floors are behind the face. */
export function launcherRack(
  outline: readonly Point2[],
  back: number,
  front: number,
  wells: readonly Point2[],
  depth: number,
): Mesh {
  const shell = prism(outline, back, front).filter(
    (t) => !t.every((p) => p[1] === front),
  );
  const holes = wells.map(([x, z]) =>
    Array.from({ length: 12 }, (_, i): Point2 => {
      const angle = (2 * Math.PI * i) / 12;
      return [x + 1.1 * Math.cos(angle), z + 1.1 * Math.sin(angle)];
    }),
  );
  return closeFront(shell, outline, front, holes, front - depth);
}

/** Close an open front with one or more blind, convex recesses. */
function closeFront(
  out: Mesh,
  outline: readonly Point2[],
  front: number,
  recesses: readonly (readonly Point2[])[],
  floor: number,
): Mesh {
  const flat = (p: Point2): Vector2 => new Vector2(...p);
  /** Faces at height y over an outline and its holes, facing +Y. */
  const cover = (
    outer: readonly Point2[],
    holes: readonly (readonly Point2[])[],
    y: number,
  ): void => {
    const points = [outer, ...holes].flat();
    for (const face of ShapeUtils.triangulateShape(
      outer.map(flat),
      holes.map((h) => h.map(flat)),
    )) {
      const [a, b, c] = face.map((i): Vec3 => [points[i][0], y, points[i][1]]);
      facing(out, a, b, c, [0, 1, 0]);
    }
  };
  cover(outline, recesses, front);
  for (const hole of recesses) {
    cover(hole, [], floor);
    const [hx, hz] = centre(hole);
    hole.forEach((p, i) => {
      const q = hole[(i + 1) % hole.length];
      const inward: Vec3 = [hx - (p[0] + q[0]) / 2, 0, hz - (p[1] + q[1]) / 2];
      const at = ([x, z]: Point2, y: number): Vec3 => [x, y, z];
      facing(out, at(p, floor), at(q, floor), at(q, front), inward);
      facing(out, at(p, floor), at(q, front), at(p, front), inward);
    });
  }
  return out;
}

/** Joint hub whose axis runs along X between two faces, the same on both. */
export function axleX(
  r: number,
  x0: number,
  x1: number,
  y: number,
  z: number,
): Mesh {
  const len = Math.abs(x1 - x0);
  return place(
    lathe(
      [
        [0, 0],
        [r * 0.62, 0],
        [r * 0.7, len * 0.08],
        [r * 0.9, len * 0.05],
        [r, len * 0.16],
        [r, len * 0.84],
        [r * 0.9, len * 0.95],
        [r * 0.7, len * 0.92],
        [r * 0.62, len],
        [0, len],
      ],
      10,
    ),
    { at: [Math.min(x0, x1), y, z], rot: [0, 0, -90] },
  );
}
