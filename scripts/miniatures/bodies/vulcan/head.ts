import { type AddPart, type Vec3 } from '../mesh';
import { sx, xdrum, zdrum, vents, turned, slab, box, beam } from '../shapes';
import { hull } from '../solids';

// The neck ring stays on the chest when the head is cut away at z 81.7.
export function head(part: AddPart): void {
  part('neck', zdrum([0, 5, 80.3], 3.4, 2.6, 24));
  part(
    'neck-ring',
    turned(
      [0, 6.2, 80.2],
      [
        [0, 0],
        [5.2, 0],
        [5.7, 0.4],
        [5.7, 1.05],
        [5.35, 1.4],
        [0, 1.4],
      ],
      24,
    ),
  );
  const center: Vec3 = [0, 7, 87.5];
  part(
    'head-bowl',
    turned(
      center,
      [
        [0, -6.6],
        [3.4, -6.2],
        [5.4, -4.7],
        [6.5, -2.3],
        [0, -2.3],
      ],
      28,
    ),
  );
  part(
    'head-rim',
    turned(
      center,
      [
        [0, -2.8],
        [6.8, -2.8],
        [6.8, -2.1],
        [6.4, -1.9],
        [0, -1.9],
      ],
      28,
    ),
  );
  part(
    'head-visor',
    turned(
      center,
      [
        [0, -2.2],
        [6.1, -2.2],
        [6.2, 1.5],
        [0, 1.5],
      ],
      28,
    ),
  );
  part(
    'head-dome',
    turned(
      center,
      [
        [0, 1.1],
        [6.8, 1.1],
        [6.75, 2.2],
        [5.9, 4.2],
        [4.3, 5.8],
        [2, 6.6],
        [0, 6.8],
      ],
      28,
    ),
  );
  part(
    'head-brow',
    hull([
      [-5.6, 9.6, 88.6],
      [5.6, 9.6, 88.6],
      [-3.4, 15, 88.8],
      [3.4, 15, 88.8],
      [-3, 14.6, 90],
      [3, 14.6, 90],
      [-5.2, 9.4, 90.8],
      [5.2, 9.4, 90.8],
    ]),
  );
  for (const a of [-50, 50]) {
    const r = (a * Math.PI) / 180,
      p = (R: number, z: number): Vec3 => [
        R * Math.sin(r),
        center[1] + R * Math.cos(r),
        z,
      ];
    part(
      'visor-post' + a,
      beam(p(6.1, 85), p(6.2, 89.2), [1.3, 1.3], [1.3, 1.3], 0.3),
    );
  }
  for (const s of [1, -1] as const) {
    part(
      'head-cheek' + s,
      slab(
        [
          [82.6, ...sx(s, 4.2, 6.2), 5, 10],
          [85.6, ...sx(s, 5, 6.8), 3.4, 10.4],
          [89.6, ...sx(s, 4.9, 6.6), 3.4, 8.8],
        ],
        0.5,
      ),
    );
    part('head-ear' + s, xdrum([6.2 * s, 6, 86.6], 1.8, 1.2, s, 20));
  }
  part(
    'chin',
    slab(
      [
        [82.1, -1.8, 1.8, 10, 12.4],
        [84.4, -2.8, 2.8, 10.6, 13.8],
      ],
      0.5,
    ),
  );
  part('chin-vent', vents([0, 13.4, 83.4], 3.8, 1.8, 2));
  part('dome-sensor', box(-2.6, 2.6, 6, 12.4, 91.4, 94.8, 0.7));
  part('fin-bracket', box(-2.4, 2.4, -1.8, 2.4, 88.2, 92.4, 0.6));
  part('fin-cap', box(-2.8, 3, -9.2, -3.6, 97.4, 99.2, 0.5));
}
