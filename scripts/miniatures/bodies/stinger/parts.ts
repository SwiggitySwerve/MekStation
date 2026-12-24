/**
 * Shapes the Stinger needs beyond the shared ones.
 */
import { type Mesh, type Point2, type Vec3 } from '../mesh';
import { lathe, loft, place } from '../solids';

export { loft };

/** Corners on a circle, counted from the first axis; `turn` is a share of the
 * step between two. */
export const polygon = (sides: number, r: number, turn = 0): Point2[] =>
  Array.from({ length: sides }, (_, k): Point2 => {
    const a = ((k + turn) * 2 * Math.PI) / sides;
    return [r * Math.cos(a), r * Math.sin(a)];
  });

/** Eight corners [x, z], one of them at the top; half a turn puts a flat side
 * there. */
export const octagon = (r: number, turn = 0): Point2[] =>
  polygon(8, r, turn).map(([z, x]) => [x, z]);

/** A solid along +Y from the origin with a blind square bore, `half` its width,
 * in its front face. Each corner of the outline [x, z] is joined to the corner
 * or edge middle of the square beside it: the board model keeps a square, and
 * makes a wedge of a round bore. */
export function blindTube(
  outline: readonly Point2[],
  half: number,
  length: number,
  depth: number,
): Mesh {
  const side = (v: number): number => (Math.abs(v) < 1e-6 ? 0 : Math.sign(v));
  const at = (loop: readonly Point2[], y: number): Vec3[] =>
    loop.map(([x, z]) => [x, y, z]);
  const bore = outline.map(
    ([x, z]): Point2 => [half * side(x), half * side(z)],
  );
  return loft([
    at(outline, 0),
    at(outline, length),
    at(bore, length),
    at(bore, length - depth),
  ]);
}

/** A plain disc along +Y from the origin. */
export const disc = (r: number, height: number, sides = 8): Mesh =>
  lathe(
    [
      [0, 0],
      [r, 0],
      [r, height],
      [0, height],
    ],
    sides,
  );

/** A turned part with this many sides laid toward +X instead of +Y, a flat side
 * up. */
export const sideways = (mesh: Mesh, at: Vec3, sides = 8): Mesh =>
  place(place(mesh, { rot: [0, 180 / sides, 0] }), { at, rot: [0, 0, -90] });
