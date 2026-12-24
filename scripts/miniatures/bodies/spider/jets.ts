import { type AddPart, type Vec3, add, mul, mapVertices } from '../mesh';
import { facePart, type Side } from '../shapes';
import { lathe, place } from '../solids';
import { shell } from './forms';

// World-space outlet centres and exhaust directions, after the torso leans.
// The higher bells sit farther aft to keep exhaust clear of the next row.
export const bellScale = 0.92;
export const banks = [
  { level: 'top', x: 4.23, y: -14.0, z: 80.2, down: 50, out: 2 },
  { level: 'middle', x: 10.25, y: -11.28, z: 70.25, down: 49, out: 23 },
  { level: 'lower', x: 4.24, y: -9.35, z: 60.1, down: 52, out: 5 },
];
export function jetAxis(down: number, out: number, s: Side): Vec3 {
  const d = (down * Math.PI) / 180,
    a = (out * Math.PI) / 180;
  return [
    s * Math.sin(a) * Math.cos(d),
    -Math.cos(a) * Math.cos(d),
    -Math.sin(d),
  ];
}
export function jets(part: AddPart, s: Side): void {
  for (const { level, x, y, z, down, out } of banks) {
    const name = (s > 0 ? 'rt-' : 'lt-') + 'frame-jet-' + level;
    const axis = jetAxis(down, out, s);
    const mouth: Vec3 = [x * s, y, z];
    const root = add(mouth, mul(axis, -9.12 * bellScale));
    // Six valleys in the lip, carried into the inner face as well.
    const bell = lathe(
      [
        [0, 0],
        [1.96, 0],
        [2.58, 1.36],
        [3.54, 2.35],
        [4.13, 3.46],
        [4.43, 4.6],
        [4.5, 5.72],
        [4.38, 6.98],
        [4.18, 7.99],
        [4.32, 8.45],
        [4.32, 8.89],
        [4.15, 9.12],
        [3.81, 9.12],
        [3.64, 8.86],
        [3.04, 5.66],
        [2.54, 4.2],
        [0, 4.2],
      ],
      36,
    );
    part(
      name,
      facePart(
        root,
        axis,
        mapVertices(bell, ([x, y, z]) => {
          const notch = (1 + Math.cos(6 * Math.atan2(z, x))) / 2;
          return mul(
            [x, y - Math.max(0, y - 8.05) * 0.31 * notch, z],
            bellScale,
          );
        }),
      ),
    );
    part(
      name + '-glass-throat',
      facePart(
        root,
        axis,
        place(
          lathe(
            [
              [0, 4],
              [2.95, 4],
              [3.75, 8.53],
              [3.6, 8.7],
              [2.36, 4.85],
              [0, 4.85],
            ],
            24,
          ),
          { scale: bellScale },
        ),
      ),
    );
  }
  const rim = shell([
    [60.8, 1.5, 5.9, -8.85, -3.5, 1.52],
    [61.8, 0.68, 7.1, -10.28, -3.6, 2.03],
    [63.1, 0.45, 7.75, -9.1, -3.5, 1.94],
    [64.8, 1, 8.9, -7.1, -4, 1.45],
  ]);
  part(
    (s > 0 ? 'rt-' : 'lt-') + 'exhaust-cradle',
    place(rim, { scale: [s * 0.915, 0.92, 1], at: [0, 4.8, -3.65] }),
  );
}
