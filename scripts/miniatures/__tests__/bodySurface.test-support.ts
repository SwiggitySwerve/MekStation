/** What can be seen of a sculpted body from outside, checked on its real STL. */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IBodyUnderTest } from './bodyFiles.test-support';

import { areaOf, areaVector, windingAt } from '../bodies/measure';
import {
  add,
  type IPart,
  mul,
  sub,
  toIndexed,
  unit,
  type Vec3,
} from '../bodies/mesh';
import { rayHits } from '../gallery/rayHits';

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
  const shared = parts.map(({ name, mesh }) => {
    let area = 0;
    for (const t of mesh) {
      const size = areaOf([t]);
      if (size < 0.01) continue;
      if (ignoreGround && t.every((v) => v[2] < 0.01)) continue;
      const out = mul(unit(areaVector(t)), HAIR);
      const n = Math.ceil(Math.sqrt(size / 0.1));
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
    return { name, area };
  });
  return shared.filter((s) => s.area > 1);
}
