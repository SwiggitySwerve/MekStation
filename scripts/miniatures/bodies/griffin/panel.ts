import { type Mesh, type Point2, type Vec3 } from '../mesh';
import { type IPlane } from '../plates';
import { plates } from '../sculpt';
import { centre, facePart } from '../shapes';

/** Keep wide faces flat. Only the cut edges catch a thin highlight. */
export function armor(points: Vec3[], cuts: IPlane[] = [], bevel = 0.34): Mesh {
  return plates(points, {
    bevel,
    cuts,
    gap: 0.24,
    depth: 0.38,
    coreBevel: 0.12,
  });
}

/** Polygonal opening looking along +Y. The inset overlaps the underside of
 * each rail. Project the whole assembly onto the host face in one frame. */
export function opening(
  at: Vec3,
  normal: Vec3,
  outline: Point2[],
  width: number,
  rise: number,
  depth: number,
): { rim: Mesh; inset: Mesh } {
  const [cx, cz] = centre(outline);
  const edge = ([x, z]: Point2, offset: number, y: number): Vec3 => {
    const d = Math.hypot(x - cx, z - cz);
    return [x + (offset * (x - cx)) / d, y, z + (offset * (z - cz)) / d];
  };
  const pose = (mesh: Mesh) => facePart(at, normal, mesh);
  const rim = pose(
    outline.flatMap((a, i) => {
      const b = outline[(i + 1) % outline.length];
      return armor(
        [a, b].flatMap((p) => [
          edge(p, width + 0.24, -depth),
          edge(p, -0.05, -depth),
          edge(p, width, rise),
          edge(p, 0.12, rise),
        ]),
        [],
        0.11,
      );
    }),
  );
  const inset = pose(
    armor(
      outline.flatMap((p) => [edge(p, 0.29, -depth), edge(p, 0.28, 0.12)]),
      [],
      0.09,
    ),
  );
  return { rim, inset };
}
