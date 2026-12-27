/** What can be seen of a sculpted body from outside, checked on its real STL. */
import { Box3, Triangle, Vector3 } from 'three';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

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

/** The parts that a ray meets, nearest first, and how far away each hit is. */
export const partHits =
  (parts: readonly IPart[]) =>
  (from: Vec3, ray: Vec3): { name: string; far: number }[] =>
    parts
      .flatMap(({ name, mesh }) => {
        const surface = {
          group: G.Upper,
          material: M.Armor,
          normals: new Float32Array(),
          ...toIndexed(mesh),
        };
        return rayHits([surface], from, ray).map((far) => ({ name, far }));
      })
      .sort((a, b) => a.far - b.far);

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
    for (const { first, second, area } of exposedOverlaps(
      parts,
      solid,
      compare,
      ignoreGround,
    )) {
      for (const name of [first, second]) {
        const previous = disputed.get(name);
        if (previous !== undefined) disputed.set(name, previous + area);
      }
    }
  }
  return refined.flatMap(({ name, area }) => {
    const measured = disputed.get(name) ?? area;
    return measured > limit ? [{ name, area: measured }] : [];
  });
}

/** Faces closer than this, in body units, lie in one plane. */
const LEVEL = 0.001;
const MIN_AREA = LEVEL * LEVEL;

/** Clip the face against the three inward half-planes of the other triangle. */
function clipped(face: Mesh[number], by: Mesh[number], normal: Vec3): Vec3[] {
  return [0, 1, 2].reduce<Vec3[]>(
    (ring, i) => {
      const inward = cross(normal, sub(by[(i + 1) % 3], by[i]));
      const side = (p: Vec3) => dot(inward, sub(p, by[i]));
      return ring.flatMap((p, k) => {
        const q = ring[(k + 1) % ring.length];
        const [a, b] = [side(p), side(q)];
        const kept = a >= 0 ? [p] : [];
        return a >= 0 === b >= 0
          ? kept
          : [...kept, add(p, mul(sub(q, p), a / (a - b)))];
      });
    },
    [...face],
  );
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
  return exposedOverlaps(
    parts.filter((p) => among(p.name)),
    solid,
  ).map(({ first, second, area }) => ({
    shells: first + ' / ' + second,
    area,
  }));
}

/** Compare selected shells, but count exposure against the complete body. */
function exposedOverlaps(
  parts: readonly IPart[],
  solid: ReturnType<typeof windingAt>,
  compare: (a: string, b: string) => boolean = () => true,
  ignoreGround = false,
): { first: string; second: string; area: number }[] {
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
      let area = 0;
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
          const ring = clipped(f.face, g.face, f.normal);
          for (let k = 1; k + 1 < ring.length; k++) {
            const piece: Mesh[number] = [ring[0], ring[k], ring[k + 1]];
            const middle = mul(add(add(piece[0], piece[1]), piece[2]), 1 / 3);
            // A cover can hide the centre but leave an exposed strip. Probe
            // just inside each corner too, avoiding the shared edges.
            const out = mul(f.normal, HAIR);
            if (
              solid(add(middle, out)) === 0 ||
              piece.some((p) => {
                const inside = add(p, mul(sub(middle, p), 0.01));
                return solid(add(inside, out)) === 0;
              })
            )
              area += areaOf([piece]);
          }
        }
      }
      return area > MIN_AREA
        ? [{ first: one.name, second: two.name, area }]
        : [];
    }),
  );
}
