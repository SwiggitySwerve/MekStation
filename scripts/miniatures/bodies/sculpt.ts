/** Local construction tools for layered armour, vents and jointed hands. */
import { type AddPart, type Mesh, type Vec3, mul, sub } from './mesh';
import {
  alongLine,
  planeAt,
  plated,
  type IPlane,
  type IPlating,
} from './plates';
import { beam, box, cutRect, facePart, type Side } from './shapes';
import { drum, place } from './solids';

/** Keep points at or below the specified X coordinate. */
export const X = (x: number): IPlane => planeAt([x, 0, 0], [1, 0, 0]);
/** Keep points at or below the specified Y coordinate. */
export const Y = (y: number): IPlane => planeAt([0, y, 0], [0, 1, 0]);
/** Keep points at or below the specified Z coordinate. */
export const Z = (z: number): IPlane => planeAt([0, 0, z], [0, 0, 1]);
/** Cutting plane through a point with the specified outward normal. */
export const at = planeAt;
/** Keep the opposite side of a cutting plane. */
export const neg = ({ n, d }: IPlane): IPlane => ({
  n: [-n[0], -n[1], -n[2]],
  d: -d,
});

/** Right-side points and their mirror images. */
export const sym = (points: readonly Vec3[]): Vec3[] =>
  points.flatMap((p): Vec3[] => [p, [-p[0], p[1], p[2]]]);

/** [z, x0, x1, y0, y1, corner] rectangles with cut corners. */
export type Level = [number, number, number, number, number, number?];
/** Stack octagonal rings for a tapered shell. */
export const loft = (levels: readonly Level[]): Vec3[] =>
  levels.flatMap(([z, x0, x1, y0, y1, c = 1]) => {
    const k = Math.min(c, (x1 - x0) / 2.5, (y1 - y0) / 2.5);
    return cutRect(x0, x1, y0, y1, k).map(([x, y]): Vec3 => [x, y, z]);
  });

/** [y, x0, x1, z0, z1, corner] sections along the front axis. */
export const tunnel = (levels: readonly Level[]): Vec3[] =>
  loft(levels).map(([x, z, y]): Vec3 => [x, y, z]);

/** Bevel the clipped shell and recess its core under narrow armour seams. */
export function plates(points: readonly Vec3[], options: IPlating = {}): Mesh {
  return plated(points, {
    gap: 0.42,
    depth: 0.65,
    coreBevel: 0.25,
    ...options,
  });
}

/** A raised plate lying on a face: centre, outward direction, width, height. */
export const tile = (
  p: Vec3,
  dir: Vec3,
  w: number,
  h: number,
  t = 0.6,
  c = 0.35,
  up?: Vec3,
): Mesh => facePart(p, dir, box(-w / 2, w / 2, -0.7, t, -h / 2, h / 2, c), up);

/** The slats of a slotted vent, n of them up a w by h opening. The dark bed
 * that shows between them is a part of its own, which the body adds. */
export function vent(
  p: Vec3,
  dir: Vec3,
  w: number,
  h: number,
  n: number,
  up?: Vec3,
): Mesh {
  const pitch = h / n;
  return facePart(
    p,
    dir,
    Array.from({ length: n }, (_, i) =>
      box(
        -w / 2,
        w / 2,
        -0.6,
        0.55,
        -h / 2 + pitch * i + pitch * 0.2,
        -h / 2 + pitch * (i + 1) - pitch * 0.2,
        0.18,
      ),
    ).flat(),
    up,
  );
}

const RAD = Math.PI / 180;

/** A round form (helmet, chest, shoulder ball) to lay curved plates on. */
export function round(
  c: Vec3,
  r: Vec3,
): { dome: (low?: number, n?: number, step?: number) => Vec3[] } {
  /** az turns from the front toward +X, el rises. */
  const on = (az: number, el: number): Vec3 => [
    c[0] + r[0] * Math.sin(az * RAD) * Math.cos(el * RAD),
    c[1] + r[1] * Math.cos(az * RAD) * Math.cos(el * RAD),
    c[2] + r[2] * Math.sin(el * RAD),
  ];
  /** The points of the whole form from el `low` to the top. */
  const dome = (low = 0, n = 28, step = 11): Vec3[] => {
    const out: Vec3[] = [on(0, 90)];
    for (let el = low; el < 90; el += step)
      for (let i = 0; i < n; i++) out.push(on(((i + 0.5) * 360) / n, el));
    return out;
  };
  return { dome };
}

/** Align local +Z with the limb and keep local +X outboard on either side. */
export function limb(
  from: Vec3,
  to: Vec3,
  side: Side,
  front?: Vec3,
  size = 1,
): (mesh: Mesh) => Mesh {
  const set = alongLine(from, to, front);
  const [a, b] = set([
    [
      [1, 0, 0],
      [0, 0, 0],
      [0, 0, 1],
    ],
  ])[0];
  const out = Math.sign((a[0] - b[0]) * side) || 1;
  return (mesh) => set(place(mesh, { scale: [size * out, size, size] }));
}

/** A closed fist past `wrist` on the line from `elbow`, its thumb toward `up`
 * and its fingers curled toward the body. On a forearm that runs along `up`
 * (vertical, unless told otherwise) the thumb goes where facePart puts a top:
 * forward on a hanging arm. `size` 1 is a hand about 7 wide. */
export function fist(
  part: AddPart,
  name: string,
  wrist: Vec3,
  elbow: Vec3,
  s: Side,
  size = 1.12,
  up: Vec3 = [0, 0, 1],
): void {
  const end = sub(mul(wrist, 2), elbow);
  const set = limb(wrist, end, s, up, size);
  const put = (tag: string, mesh: Mesh): void => part(name + tag, set(mesh));
  put(
    'frame-wrist',
    place(drum(2.5, 3.4, 12), { at: [0, 0, -1.8], rot: [90, 0, 0] }),
  );
  put(
    'palm',
    plates(
      loft([
        [0.8, -1.3, 1.9, -2.7, 2.7, 0.7],
        [2.2, -1.5, 2.3, -3.3, 3.2, 0.8],
        [5.4, -1.2, 2.3, -3.3, 3.2, 0.7],
      ]),
      { bevel: 0.45 },
    ),
  );
  put(
    'knuckle-plate',
    plates(
      loft([
        [1.6, 1.8, 2.9, -2.6, 2.6, 0.5],
        [4.8, 1.8, 3, -2.9, 2.8, 0.5],
      ]),
      { bevel: 0.4 },
    ),
  );
  for (let i = 0; i < 4; i++) {
    const y = -2.5 + i * 1.65;
    const k = i === 0 ? 0.5 : i === 3 ? 0.2 : 0;
    // A bevelled finger segment between two bends in the hand plane.
    const seg = (a: [number, number], b: [number, number], t: number): Mesh => {
      const d = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(d[0], d[1]);
      const n = [((-d[1] / l) * t) / 2, ((d[0] / l) * t) / 2];
      return plates(
        [a, b].flatMap(([px, pz]) =>
          [-1, 1].flatMap((e) =>
            [-0.76, 0.76].map(
              (yy): Vec3 => [px + n[0] * e, y + yy, pz + n[1] * e],
            ),
          ),
        ),
        { bevel: 0.35 },
      );
    };
    put(`finger${i}a`, seg([1.35, 4.6], [1.1, 7.9 - k], 1.9));
    put(`finger${i}b`, seg([1.7, 8 - k], [-1.9, 7.7 - k], 1.8));
    put(`finger${i}c`, seg([-2, 8 - k], [-1.75, 5.1], 1.55));
  }
  const thumb = (a: Vec3, b: Vec3, w: number): Mesh =>
    beam(a, b, [w, w * 0.95], [w * 0.9, w * 0.85], 0.4);
  put('thumb-a', thumb([-0.4, 3, 2], [-0.9, 4.2, 5], 2));
  put('thumb-b', thumb([-0.8, 4.2, 4.6], [-1.7, 3.7, 7.4], 1.8));
}
