/** What can be seen of a sculpted body from outside, checked on its real STL. */
import { Box3, Plane, Triangle, Vector3 } from 'three';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { ISculptedBody } from '../bodies/sculpted';
import type { IBodyUnderTest } from './bodyFiles.test-support';

import {
  areaOf,
  areaVector,
  bounds,
  type IBounds,
  shells,
  windingAt,
} from '../bodies/measure';
import {
  add,
  cross,
  dot,
  type IPart,
  type Mesh,
  mul,
  sub,
  toIndexed,
  unit,
  type Vec3,
} from '../bodies/mesh';
import { clipToHalfPlane } from '../gallery/launcherClearance';
import { rayHits } from '../gallery/rayHits';

/** The measured bounds of a named solid. */
export const partExtent =
  (parts: readonly IPart[]) =>
  (name: string): IBounds => {
    const part = parts.find((p) => p.name === name);
    if (!part) throw Error('Missing part ' + name);
    return bounds(part.mesh);
  };

/** Test whole triangles against the front of the seat, including a plate that
 * crosses the entire firing path without putting a corner inside it. */
export function obstructingParts(
  parts: readonly IPart[],
  [x, start, z]: Vec3,
  [width, height, length]: Vec3,
): string[] {
  const envelope = new Box3(
    new Vector3(x - width / 2, start, z - height / 2),
    new Vector3(x + width / 2, start + length, z + height / 2),
  );
  const triangle = new Triangle();
  const blocked = parts.filter(({ mesh }) =>
    mesh.some(([a, b, c]) => {
      triangle.a.set(...a);
      triangle.b.set(...b);
      triangle.c.set(...c);
      return envelope.intersectsTriangle(triangle);
    }),
  );
  return blocked.map((p) => p.name);
}

/** A part mesh as an upper armor surface, for the gallery ray test. */
export const meshSurface = (mesh: Mesh) => ({
  group: G.Upper,
  material: M.Armor,
  normals: new Float32Array(),
  ...toIndexed(mesh),
});

/** The parts that a ray meets, nearest first, and how far away each hit is. */
export const partHits =
  (parts: readonly IPart[]) =>
  (from: Vec3, ray: Vec3): { name: string; far: number }[] =>
    parts
      .flatMap(({ name, mesh }) =>
        rayHits([meshSurface(mesh)], from, ray).map((far) => ({ name, far })),
      )
      .sort((a, b) => a.far - b.far);

/** The parts whose names match, the bounds of all of them together, and the
 * first part that a ray meets with how far away it is. */
export function partQueries(parts: readonly IPart[]) {
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const box = (pattern: RegExp): IBounds => {
    const found = matching(pattern);
    if (!found.length) throw Error('Missing part ' + pattern);
    return bounds(found.flatMap((p) => p.mesh));
  };
  const hits = partHits(parts);
  const firstHit = (from: Vec3, ray: Vec3) => hits(from, ray)[0];
  return { matching, box, firstHit };
}

/** The parts named for a right arm, torso or leg that are not on the right of
 * the middle, and the left ones that are not on the left. */
export const partsOnWrongSide = (parts: readonly IPart[]): string[] =>
  parts
    .filter(({ name, mesh }) => {
      const side = /^r[atl]-/.test(name) ? 1 : /^l[atl]-/.test(name) ? -1 : 0;
      const { lo, hi } = bounds(mesh);
      return side !== 0 && side * (lo[0] + hi[0]) <= 0;
    })
    .map((p) => p.name);

/** Outside the center torso, legs turn with the lower body and all else with
 * the upper body. */
export function expectLegsBelowWaist({
  parts,
  finish,
}: Pick<ISculptedBody, 'parts' | 'finish'>): void {
  const names = parts.map(([name]) => name);
  for (const name of names.filter((n) => !n.startsWith('ct-')))
    expect([name, finish(name).group]).toEqual([
      name,
      /^[lr]l-/.test(name) ? G.Lower : G.Upper,
    ]);
}

const HAIR = 0.002;
const onGround = (face: Mesh[number]) => face.every((p) => p[2] < 0.01);

/** Parts with a face in the same plane as a face of another paint, and the area
 * of it. Two paints in one plane flicker. Just outside such a face is open air,
 * just behind it is a part of another paint. A line where two parts cross also
 * counts a little, so each part may have an area of 1. `ignoreGround` leaves out
 * the undersides that the body stands on, which are never seen. */
export function sharedPlanes(
  { body, parts }: Pick<IBodyUnderTest, 'body' | 'parts'>,
  { ignoreGround }: { readonly ignoreGround: boolean },
): { name: string; area: number }[] {
  const paint = (name: string) => body.finish(name).material;
  const solid = windingAt(parts.flatMap((p) => p.mesh));
  const others = new Map(
    [...new Set(parts.map((p) => paint(p.name)))].map((own) => [
      own,
      windingAt(
        parts.filter((p) => paint(p.name) !== own).flatMap((p) => p.mesh),
      ),
    ]),
  );
  const sharedArea = ({ name, mesh }: IPart, density: number) => {
    let area = 0;
    for (const t of mesh) {
      const size = areaOf([t]);
      if (size < 0.01) continue;
      if (ignoreGround && onGround(t)) continue;
      const out = mul(unit(areaVector(t)), HAIR);
      const n = Math.ceil(Math.sqrt(size / 0.1) * density);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n - i; j++) {
          const u = (i + 0.33) / n,
            v = (j + 0.33) / n;
          const spot = add(
            add(mul(t[0], 1 - u - v), mul(t[1], u)),
            mul(t[2], v),
          );
          if (
            solid(add(spot, out)) === 0 &&
            others.get(paint(name))!(sub(spot, out)) > 0
          )
            area += (2 * size) / (n * (n + 1));
        }
    }
    return area;
  };
  // A crossing edge can line up with an entire row of samples. Remeasure
  // suspected overlaps on a finer grid before applying the same area limit.
  const limit = 1;
  const suspects = parts.filter((part) => sharedArea(part, 1) > limit);
  const refined = suspects.map((part) => ({
    name: part.name,
    area: sharedArea(part, 6),
  }));
  // A thin, flat strip can fall between rows on the finer grid. Resolve a
  // disagreement by clipping the faces and adding exposed areas per part.
  const disputed = new Map(
    refined.filter(({ area }) => area <= limit).map(({ name }) => [name, 0]),
  );
  if (disputed.size) {
    const compare = (a: string, b: string) =>
      (disputed.has(a) || disputed.has(b)) && paint(a) !== paint(b);
    const visible = visiblePaint(parts, solid);
    // A rim and its end cap can cover the same patch of the deck. After
    // counting a patch, keep only the unused part of that face for later pairs.
    const remaining = new Map<IFace, Vector3[][]>();
    const count = (name: string, face: IFace, other: IFace) => {
      let area = disputed.get(name);
      if (area === undefined) return;
      const left: Vector3[][] = [];
      for (const polygon of remaining.get(face) ?? [corners(face)]) {
        const common = clipped(polygon, other.face, face.normal, left);
        if (common.length >= 3) area += visible(common, face.normal);
      }
      remaining.set(face, left);
      disputed.set(name, area);
    };
    for (const { first, second, pairs } of matchingShells(
      parts,
      compare,
      ignoreGround,
    )) {
      for (const [f, g] of pairs) {
        count(first, f, g);
        count(second, g, f);
      }
    }
  }
  return refined.flatMap(({ name, area }) => {
    const measured = disputed.get(name);
    if (measured === undefined) return [{ name, area }];
    // Clipping a slanted panel at body scale can move an exact unit above
    // one as the order of the covers changes. This allowance is a millionth
    // of the smallest face area we compare and applies only after clipping.
    const areaRoundoff = 1e-12;
    return measured - limit > areaRoundoff ? [{ name, area: measured }] : [];
  });
}

/** Faces closer than this, in body units, lie in one plane. */
const LEVEL = 0.001;
const MIN_AREA = LEVEL * LEVEL;

interface IFace extends IBounds {
  readonly face: Mesh[number];
  readonly normal: Vec3;
}

const corners = ({ face }: IFace) => face.map((p) => new Vector3(...p));

/** Clip against the triangle's three inward half-planes. Each rejected slice
 * lies beyond this edge and inside all previous edges, so the slices are
 * disjoint. Paint needs those slices for the next triangle on the same face. */
function clipped(
  polygon: Vector3[],
  by: Mesh[number],
  normal: Vec3,
  outside?: Vector3[][],
): Vector3[] {
  let ring = polygon;
  for (let i = 0; i < 3 && ring.length; i++) {
    const inward = cross(normal, sub(by[(i + 1) % 3], by[i]));
    const side = (p: Vector3) => dot(inward, sub(p.toArray(), by[i]));
    if (outside) {
      // A common edge has no area. Keeping it as another polygon would
      // multiply zero-width slices where many triangles meet.
      if (!ring.some((p) => side(p) < 0)) continue;
      if (!ring.some((p) => side(p) > 0)) {
        outside.push(ring);
        return [];
      }
      const slice = clipToHalfPlane(ring, (p) => -side(p));
      if (slice.length >= 3) outside.push(slice);
    }
    ring = clipToHalfPlane(ring, side);
  }
  return ring;
}

type Exposure = (piece: Mesh[number], normal: Vec3) => number;

/** Split a disputed patch just outside the paint wherever a solid can cross
 * it. Each cell is convex and its interior is either all air or all covered.
 * A narrow rib can cover every sample without covering much of the patch. */
function visiblePaint(
  parts: readonly IPart[],
  solid: ReturnType<typeof windingAt>,
) {
  const covers = parts.map(({ mesh }) => {
    const { lo, hi } = bounds(mesh);
    return { mesh, box: new Box3(new Vector3(...lo), new Vector3(...hi)) };
  });
  const face = new Triangle();
  const plane = new Plane();
  return (polygon: Vector3[], normal: Vec3) => {
    const out = new Vector3(...normal).multiplyScalar(HAIR);
    const patch = polygon.map((p) => p.clone().add(out));
    const box = new Box3().setFromPoints(patch);
    let cells = [patch];
    for (const part of covers) {
      if (!box.intersectsBox(part.box)) continue;
      for (const [a, b, c] of part.mesh) {
        face.a.set(...a);
        face.b.set(...b);
        face.c.set(...c);
        if (!box.intersectsTriangle(face)) continue;
        face.getPlane(plane);
        const side = (p: Vector3) => plane.distanceToPoint(p);
        cells = cells.flatMap((cell) => {
          // Don't split an edge again along the plane that just made it.
          const distances = cell.map(side);
          if (Math.min(...distances) >= -1e-9 || Math.max(...distances) <= 1e-9)
            return [cell];
          return [
            clipToHalfPlane(cell, side),
            clipToHalfPlane(cell, (p) => -side(p)),
          ];
        });
      }
    }
    let area = 0;
    for (const cell of cells) {
      const middle = cell.reduce((sum, p) => sum.add(p), new Vector3());
      if (solid(middle.divideScalar(cell.length).toArray()) !== 0) continue;
      for (let i = 1; i + 1 < cell.length; i++)
        area += face.set(cell[0], cell[i], cell[i + 1]).getArea();
    }
    return area;
  };
}

/** Count a whole triangle if its centre or a point just inside a corner
 * is exposed. A cover can hide the middle and leave a visible strip. */
function sampledExposure(solid: ReturnType<typeof windingAt>): Exposure {
  return (piece, normal) => {
    const out = mul(normal, HAIR);
    const middle = mul(add(add(piece[0], piece[1]), piece[2]), 1 / 3);
    if (
      solid(add(middle, out)) === 0 ||
      piece.some((p) => {
        const inside = add(p, mul(sub(middle, p), 0.01));
        return solid(add(inside, out)) === 0;
      })
    )
      return areaOf([piece]);
    return 0;
  };
}

/** Pairs of shells whose faces cover each other in one plane, facing the same
 * way, with open air in front. Area counts whole overlap triangles with at
 * least one exposed sample. A renderer picks either
 * face there, so an edge or a shade can flicker. The shells may belong to one
 * part. Only shells of the parts that `among` accepts are compared; the whole
 * body decides what is open air. */
export function doubledFaces(
  parts: readonly IPart[],
  among: (name: string) => boolean = () => true,
): { shells: string; area: number }[] {
  const solid = windingAt(parts.flatMap((p) => p.mesh));
  const exposed = sampledExposure(solid);
  return matchingShells(
    parts.filter((p) => among(p.name)),
    () => true,
    false,
  ).flatMap(({ first, second, pairs }) => {
    let area = 0;
    for (const [f, g] of pairs) {
      const ring = clipped(corners(f), g.face, f.normal);
      for (let k = 1; k + 1 < ring.length; k++) {
        const piece: Mesh[number] = [
          ring[0].toArray(),
          ring[k].toArray(),
          ring[k + 1].toArray(),
        ];
        area += exposed(piece, f.normal);
      }
    }
    return area > MIN_AREA ? [{ shells: first + ' / ' + second, area }] : [];
  });
}

/** Candidate coplanar faces, grouped by the two shells they came from. */
function matchingShells(
  parts: readonly IPart[],
  compare: (a: string, b: string) => boolean,
  ignoreGround: boolean,
) {
  const all = parts.flatMap(({ name, mesh }) =>
    shells(mesh).map((shell) => ({
      ...shell,
      name,
      faces: shell.mesh
        .filter(
          (face) =>
            areaOf([face]) > MIN_AREA && !(ignoreGround && onGround(face)),
        )
        .map((face) => ({
          face,
          normal: unit(areaVector(face)),
          ...bounds([face]),
        })),
    })),
  );
  const meet = (a: IBounds, b: IBounds) =>
    [0, 1, 2].every(
      (i) => a.lo[i] <= b.hi[i] + LEVEL && b.lo[i] <= a.hi[i] + LEVEL,
    );
  return all.flatMap((one, i) =>
    all.slice(i + 1).flatMap((two) => {
      if (!meet(one, two) || !compare(one.name, two.name)) return [];
      const near = two.faces.filter((f) => meet(f, one));
      const pairs: [IFace, IFace][] = [];
      for (const f of one.faces) {
        if (!near.length || !meet(f, two)) continue;
        for (const g of near) {
          if (dot(f.normal, g.normal) < 0.99999 || !meet(f, g)) continue;
          if (
            g.face.some(
              (p) => Math.abs(dot(f.normal, sub(f.face[0], p))) > LEVEL,
            )
          )
            continue;
          pairs.push([f, g]);
        }
      }
      return pairs.length ? [{ first: one.name, second: two.name, pairs }] : [];
    }),
  );
}
