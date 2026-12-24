import type { AddPart } from '../mesh';

import { bevelled, inset, planesOf } from '../plates';
import { at, neg, sym, Y, Z } from '../sculpt';

// Taper through the lower ribs and slope back under the helmet. The low
// rear edge wraps behind the waist while the front leaves the joint visible.
// Four vertices share the rake of the upper front plate, so the two
// mirrored web sectors have an uninterrupted surface for their mounts.
const chestFace = (x: number, z: number): [number, number, number] => [
  x,
  15.75 - 0.36 * (x - 3.15) - 0.635 * (z - 72.7),
  z,
];
const breast = sym([
  [5.58, -3.3, 55.2],
  [6.17, 6.9, 58.75],
  [3.02, 10.35, 59.21],
  [7.16, -4.7, 61.2],
  [7.21, 9.3, 61.8],
  [4.05, 14.9, 62.1],
  [8.95, -5.15, 66.2],
  [8.95, 9.45, 66.2],
  [7.45, 14.45, 66.2],
  [2.7, 18.1, 66.2],
  [10.72, -4.9, 75.6],
  [10.72, 8.65, 75.6],
  chestFace(7.7, 73.95),
  chestFace(3.15, 72.7),
  [9.25, -4.75, 81.25],
  [9.25, 7.75, 80.8],
  chestFace(6.75, 79.5),
  chestFace(3.2, 78.85),
]);
// Radial seams all share the socket axis. Each sector has its own
// transverse cut so that a web cell can stay broad on the sloping chest.
export function web(part: AddPart): void {
  const planes = planesOf(breast);
  part('ct-frame-breast', bevelled(inset(planes, 0.78), 0.34));
  const axes = [-90, -48, -16, 16, 48, 90, 141, 219, 270];
  for (let i = 1; i < axes.length; i++) {
    const a = (axes[i - 1] * Math.PI) / 180,
      b = (axes[i] * Math.PI) / 180,
      mid = (a + b) / 2;
    const spoke = (theta: number) =>
      at([0, 0, 66.2], [Math.cos(theta), 0, -Math.sin(theta)]);
    const sector = inset([neg(spoke(a)), spoke(b)], 0.18);
    const normal: [number, number, number] = [Math.sin(mid), 0, Math.cos(mid)];
    const across = (r: number) =>
      at([r * normal[0], 0, 66.2 + r * normal[2]], normal);
    const tag =
      i <= 2 || i === 8 ? 'lt-' : i === 4 || i === 5 || i === 6 ? 'rt-' : 'ct-';
    // Keep the rear sectors ahead of the two lower exhaust throats.
    const aboveOutlet = i === 6 || i === 8;
    const cell = (d0: number, d1: number) =>
      bevelled(
        [
          ...planes,
          ...sector,
          neg(across(d0)),
          across(d1),
          ...(aboveOutlet ? [neg(Y(-4.7))] : []),
        ],
        0.42,
      );
    const radius =
      i === 1 || i === 5 ? 8.25 : i === 7 ? 5.5 : i > 5 ? 6.3 : 9.35;
    part(tag + 'web-' + i, cell(i > 5 ? 1.85 : 2.25, radius - 0.18));
    if (aboveOutlet) {
      const share = [...planes, ...sector, neg(across(radius + 0.18))];
      for (const [k, p] of [Z(62.1), neg(Z(62.1))].entries())
        part(
          tag + 'wall-' + i + '-' + k,
          bevelled([...share, ...inset([p], 0.16)], 0.4),
        );
    } else part(tag + 'wall-' + i, cell(radius + 0.18, 20));
  }
}
