import { sub, type Vec3 } from './mesh';

/**
 * The knee at lateral position `x`: where the two link circles from the ankle
 * (`calf` long) and the hip (`thigh` long) meet in the y-z plane, after the
 * sideways reach is taken off each link.
 */
export function kneePoint(
  hip: Vec3,
  ankle: Vec3,
  x: number,
  calf: number,
  thigh: number,
): Vec3 {
  const [, dy, dz] = sub(hip, ankle);
  const d = Math.hypot(dy, dz);
  const a = calf ** 2 - (x - ankle[0]) ** 2,
    b = thigh ** 2 - (x - hip[0]) ** 2;
  const reach = (d * d + a - b) / (2 * d);
  const bend = Math.sqrt(a - reach * reach);
  return [
    x,
    ankle[1] + (reach * dy + bend * dz) / d,
    ankle[2] + (reach * dz - bend * dy) / d,
  ];
}
