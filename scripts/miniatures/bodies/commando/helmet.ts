import type { Mesh, Vec3 } from '../mesh';

import { plates, round } from '../sculpt';

/** Middle and half sizes of the round helmet. */
const C: Vec3 = [0, -0.7, 88.6];
const R: Vec3 = [8.2, 9.2, 8.6];
export const rad = Math.PI / 180;
/** A point on the helmet: turn from the front, height angle, share of the radius. */
export const on = (az: number, el: number, k = 1): Vec3 => [
  C[0] + R[0] * k * Math.sin(az * rad) * Math.cos(el * rad),
  C[1] + R[1] * k * Math.cos(az * rad) * Math.cos(el * rad),
  C[2] + R[2] * k * Math.sin(el * rad),
];
/** The points of the whole helmet, from its rim line to the crown. */
export const dome = (): Vec3[] => round(C, R).dome();
/** A point on an upright oval at height z. */
export const oval = (
  az: number,
  z: number,
  rx: number,
  front: number,
  back: number,
): Vec3 => {
  const c = Math.cos(az * rad);
  return [rx * Math.sin(az * rad), c > 0 ? front * c : back * c, z];
};
export const around = (n: number): number[] =>
  Array.from({ length: n }, (_, i) => ((i + 0.5) * 360) / n);
/** A curved plate on the helmet between two turns and two heights. */
export const patch = (
  a0: number,
  a1: number,
  rows: readonly [number, number, number][],
  bevel = 0.4,
): Mesh =>
  plates(
    rows.flatMap(([el, inner, outer]) =>
      [a0, (a0 + a1) / 2, a1].flatMap((a) => [
        on(a, el, inner),
        on(a, el, outer),
      ]),
    ),
    { bevel },
  );
